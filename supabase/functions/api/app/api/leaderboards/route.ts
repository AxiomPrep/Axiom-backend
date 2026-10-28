import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

function periodBounds(period: "week" | "month" | "all") {
  if (period === "all") return { from: null as string | null };
  const ms = period === "week" ? 7 * 86400000 : 30 * 86400000;
  return { from: new Date(Date.now() - ms).toISOString() };
}

/** Gold-first leaderboard (doc §08). Falls back to wallet totals for all-time. */
export async function GET(req: Request) {
  try {
    const { profile } = await requireProfile();
    const admin = createAdminClient();
    const url = new URL(req.url);
    const scope = url.searchParams.get("scope") || "global";
    const period = (url.searchParams.get("period") || "all") as "week" | "month" | "all";
    const { from } = periodBounds(period);

    const scores = new Map<
      string,
      { user_id: string; gold: number; silver: number }
    >();

    if (period === "all" && scope === "global") {
      const { data: wallets, error } = await admin
        .from("coin_wallets")
        .select("user_id, gold_coins, silver_coins")
        .order("gold_coins", { ascending: false })
        .limit(200);
      if (error) {
        return json({
          scope,
          period,
          ranking_rule: "Gold coins first, then Silver coins",
          rankings: [],
        });
      }
      for (const w of wallets ?? []) {
        scores.set(w.user_id, {
          user_id: w.user_id,
          gold: w.gold_coins,
          silver: w.silver_coins,
        });
      }
    } else {
      let q = admin.from("coin_events").select("user_id, coin_type, amount");
      if (from) q = q.gte("created_at", from);
      const { data: events, error } = await q.limit(10000);
      if (error) throw error;

      let filtered = events ?? [];
      if (scope === "friends") {
        const { data: friends } = await admin
          .from("leaderboard_friends")
          .select("friend_id")
          .eq("owner_id", profile.id);
        const ids = new Set([profile.id, ...(friends ?? []).map((f) => f.friend_id)]);
        filtered = filtered.filter((e) => ids.has(e.user_id));
      }

      for (const e of filtered) {
        const cur = scores.get(e.user_id) || { user_id: e.user_id, gold: 0, silver: 0 };
        if (e.coin_type === "gold") cur.gold += e.amount;
        else cur.silver += e.amount;
        scores.set(e.user_id, cur);
      }
    }

    if (scope === "friends" && period === "all") {
      const { data: friends } = await admin
        .from("leaderboard_friends")
        .select("friend_id")
        .eq("owner_id", profile.id);
      const ids = new Set([profile.id, ...(friends ?? []).map((f) => f.friend_id)]);
      for (const key of [...scores.keys()]) {
        if (!ids.has(key)) scores.delete(key);
      }
      // ensure friends with wallets are included
      const { data: wallets } = await admin
        .from("coin_wallets")
        .select("user_id, gold_coins, silver_coins")
        .in("user_id", [...ids]);
      for (const w of wallets ?? []) {
        if (!scores.has(w.user_id)) {
          scores.set(w.user_id, {
            user_id: w.user_id,
            gold: w.gold_coins,
            silver: w.silver_coins,
          });
        }
      }
    }

    const ranked = [...scores.values()]
      .sort((a, b) => b.gold - a.gold || b.silver - a.silver)
      .slice(0, 100);

    const ids = ranked.map((r) => r.user_id);
    const { data: profiles } = ids.length
      ? await admin.from("profiles").select("id, full_name, avatar_url").in("id", ids)
      : { data: [] as Array<{ id: string; full_name: string | null; avatar_url: string | null }> };
    const map = new Map((profiles ?? []).map((p) => [p.id, p]));

    return json({
      scope,
      period,
      ranking_rule: "Gold coins first, then Silver coins",
      rankings: ranked.map((r, i) => ({
        rank: i + 1,
        user_id: r.user_id,
        gold_coins: r.gold,
        silver_coins: r.silver,
        full_name: map.get(r.user_id)?.full_name ?? null,
        avatar_url: map.get(r.user_id)?.avatar_url ?? null,
        is_me: r.user_id === profile.id,
      })),
    });
  } catch (err) {
    return handleError(err);
  }
}

const friendSchema = z.object({ friend_id: z.string().uuid() });

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = friendSchema.parse(await req.json());
    if (body.friend_id === profile.id) {
      throw new ApiError(400, "invalid_friend", "Cannot add yourself");
    }
    const { data, error } = await supabase
      .from("leaderboard_friends")
      .upsert(
        { owner_id: profile.id, friend_id: body.friend_id },
        { onConflict: "owner_id,friend_id" }
      )
      .select("*")
      .single();
    if (error) throw error;
    return json({ friend: data }, 201);
  } catch (err) {
    return handleError(err);
  }
}

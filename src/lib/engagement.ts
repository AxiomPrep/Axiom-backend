import { createAdminClient } from "@/lib/supabase/admin";
import { SupabaseClient } from "@supabase/supabase-js";
import { getSetting } from "@/lib/product";

const EMPTY_WALLET = {
  user_id: "",
  silver_coins: 0,
  gold_coins: 0,
  lecture_seconds_banked: 0,
};

async function ensureWallet(admin: ReturnType<typeof createAdminClient>, userId: string) {
  const { data, error } = await admin.from("coin_wallets").select("*").eq("user_id", userId).maybeSingle();
  if (error) return { ...EMPTY_WALLET, user_id: userId };
  if (data) return data;
  const { data: created, error: insertError } = await admin
    .from("coin_wallets")
    .insert({ user_id: userId })
    .select("*")
    .single();
  if (insertError || !created) return { ...EMPTY_WALLET, user_id: userId };
  return created;
}

export async function getCoinWallet(userId: string) {
  const admin = createAdminClient();
  return ensureWallet(admin, userId);
}

/** 1 gold coin per question solved */
export async function awardGoldForQuestion(
  userId: string,
  opts: { source?: string; sourceId?: string | null; meta?: Record<string, unknown> } = {}
) {
  const admin = createAdminClient();
  const perQ = Number(await getSetting("gold_coins_per_question", 1));
  const wallet = await ensureWallet(admin, userId);

  await admin.from("coin_events").insert({
    user_id: userId,
    coin_type: "gold",
    amount: perQ,
    reason: "question_solved",
    source: opts.source ?? "practice",
    source_id: opts.sourceId ?? null,
    meta: opts.meta ?? {},
  });

  const { data } = await admin
    .from("coin_wallets")
    .update({
      gold_coins: wallet.gold_coins + perQ,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .select("*")
    .single();

  return data;
}

/**
 * Silver: 10 coins per 1 hour of lecture watched.
 * Banks leftover seconds until a full hour is reached.
 */
export async function awardSilverForLectureSeconds(
  userId: string,
  watchedSec: number,
  opts: { sourceId?: string | null; meta?: Record<string, unknown> } = {}
) {
  if (watchedSec <= 0) return getCoinWallet(userId);

  const admin = createAdminClient();
  const perHour = Number(await getSetting("silver_coins_per_lecture_hour", 10));
  const wallet = await ensureWallet(admin, userId);

  const totalSec = wallet.lecture_seconds_banked + watchedSec;
  const hours = Math.floor(totalSec / 3600);
  const remainder = totalSec % 3600;
  const silverGain = hours * perHour;

  if (silverGain > 0) {
    await admin.from("coin_events").insert({
      user_id: userId,
      coin_type: "silver",
      amount: silverGain,
      reason: "lecture_watched",
      source: "lecture",
      source_id: opts.sourceId ?? null,
      meta: { ...(opts.meta ?? {}), watched_sec: watchedSec, hours_credited: hours },
    });
  }

  const { data } = await admin
    .from("coin_wallets")
    .update({
      silver_coins: wallet.silver_coins + silverGain,
      lecture_seconds_banked: remainder,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .select("*")
    .single();

  return data;
}

export async function logStudyActivity(
  supabase: SupabaseClient,
  opts: {
    userId: string;
    sessionId?: string | null;
    subjectId?: string | null;
    activityType: string;
    label: string;
    durationSec?: number;
    questionsSolved?: number;
    meta?: Record<string, unknown>;
  }
) {
  let sessionId = opts.sessionId ?? null;
  if (!sessionId) {
    const { data: running } = await supabase
      .from("study_sessions")
      .select("id")
      .eq("user_id", opts.userId)
      .eq("status", "running")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    sessionId = running?.id ?? null;
  }
  if (!sessionId) return null;

  const { data, error } = await supabase
    .from("study_session_activities")
    .insert({
      session_id: sessionId,
      user_id: opts.userId,
      subject_id: opts.subjectId ?? null,
      activity_type: opts.activityType,
      label: opts.label,
      duration_sec: opts.durationSec ?? 0,
      questions_solved: opts.questionsSolved ?? 0,
      meta: opts.meta ?? {},
    })
    .select("*")
    .single();
    if (error) return null;
  return data;
}

/** Map plan.features jsonb → entitlement feature keys */
export function featureKeysFromPlan(features: Record<string, unknown> | null | undefined): string[] {
  const f = features || {};
  const keys = new Set<string>();

  if (f.platform || f.all_features || f.practice) {
    keys.add("practice");
    keys.add("pyq");
    keys.add("premium");
    keys.add("ai_tutor");
    keys.add("all_content");
    keys.add("timer");
    keys.add("coins");
    keys.add("todo");
    keys.add("ncert");
  }
  if (f.mentorship_a) keys.add("mentorship_a");
  if (f.mentorship_b) keys.add("mentorship_b");
  if (f.ai_tutor) keys.add("ai_tutor");
  if (f.premium) keys.add("premium");
  if (f.practice) keys.add("practice");
  if (f.pyq) keys.add("pyq");
  if (f.all_content) keys.add("all_content");

  return [...keys];
}

import { requireProfile } from "@/lib/auth";
import { getCoinWallet } from "@/lib/engagement";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    const { profile, supabase } = await requireProfile();
    const wallet = await getCoinWallet(profile.id);
    const { data: events, error } = await supabase
      .from("coin_events")
      .select("*")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(50);

    return json({
      wallet: {
        silver_coins: wallet.silver_coins,
        gold_coins: wallet.gold_coins,
        lecture_seconds_banked: wallet.lecture_seconds_banked,
      },
      rules: {
        silver: "10 coins for every 1 hour of lecture watched",
        gold: "1 coin for every question solved",
        ranking: "Gold coins rank first, then Silver",
      },
      recent: error ? [] : events ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}

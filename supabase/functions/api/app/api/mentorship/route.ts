import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    const { supabase, profile } = await requireProfile();
    const { data: enrollments, error } = await supabase
      .from("mentorship_enrollments")
      .select("*")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false });

    const list = error ? [] : enrollments ?? [];
    const active = list.find((e) => e.status === "active") ?? null;

    return json({
      active,
      enrollments: list,
      tiers: {
        a: {
          label: "Mentorship A",
          mentors: "GMC & NIT student mentors",
          perks: [
            "1:1 mentorship calls",
            "Dedicated WhatsApp group",
            "Weekly student progress report",
            "Parent report every 15 days",
            "Weekly 1:1 meet call",
          ],
        },
        b: {
          label: "Mentorship B",
          mentors: "AIIMS · IIT Delhi · IIT Bombay · ISI Kolkata",
          perks: [
            "1:1 mentorship calls with top-tier mentors",
            "Dedicated WhatsApp group",
            "Weekly student progress report",
            "Parent report every 15 days",
            "Weekly 1:1 meet call",
          ],
        },
      },
    });
  } catch (err) {
    return handleError(err);
  }
}

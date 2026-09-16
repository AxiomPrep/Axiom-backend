import { createServerSupabase } from "@/lib/supabase/server";
import { handleError, json } from "@/lib/http";

const FULL_COLUMNS =
  "id, name, slug, type, price_paise, duration_days, features, tagline, includes_platform, mentorship_tier, sort_order, is_active";
const BASE_COLUMNS = "id, name, type, price_paise, duration_days, features, is_active, created_at";

type PlanRow = {
  id: string;
  name: string;
  slug?: string | null;
  type: string;
  price_paise: number;
  duration_days: number;
  features?: Record<string, unknown> | null;
  tagline?: string | null;
  includes_platform?: boolean | null;
  mentorship_tier?: string | null;
  sort_order?: number | null;
  is_active?: boolean;
  created_at?: string;
};

export async function GET() {
  try {
    const supabase = await createServerSupabase();
    let { data, error } = await supabase
      .from("plans")
      .select(FULL_COLUMNS)
      .eq("is_active", true)
      .order("sort_order");

    if (error?.code === "42703") {
      const fallback = await supabase
        .from("plans")
        .select(BASE_COLUMNS)
        .eq("is_active", true)
        .order("created_at");
      data = fallback.data as typeof data;
      error = fallback.error;
    }

    if (error) throw error;

    const plans = (data ?? []).map((p) => shapePlan(p as PlanRow));
    plans.sort((a, b) => a.sort_order - b.sort_order);

    return json({ plans });
  } catch (err) {
    return handleError(err);
  }
}

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function shapePlan(p: PlanRow) {
  const features = { ...(p.features ?? {}) };
  delete features.ai_tutor;
  return {
    ...p,
    features,
    slug: p.slug || slugify(p.name),
    tagline: p.tagline ?? null,
    includes_platform: p.includes_platform ?? Boolean(features.platform || features.all_features),
    mentorship_tier: p.mentorship_tier ?? (features.mentorship_a ? "a" : features.mentorship_b ? "b" : "none"),
    sort_order: p.sort_order ?? 0,
    price_inr: Math.round((p.price_paise || 0) / 100),
    bullets: bulletsForPlan({
      slug: p.slug,
      includes_platform: p.includes_platform,
      mentorship_tier: p.mentorship_tier,
      features,
    }),
  };
}

function bulletsForPlan(p: {
  slug?: string | null;
  includes_platform?: boolean | null;
  mentorship_tier?: string | null;
  features?: Record<string, unknown>;
}) {
  const bullets: string[] = [];
  if (p.includes_platform || p.features?.platform || p.features?.all_features) {
    bullets.push(
      "5-tier Practice Engine",
      "PYQ Bank (Exam-wise)",
      "Top Teachers Library",
      "Lecture Player + PYQ Bridge",
      "Top Modules, Quiz Test, Level Based Guidance Test",
      "Community (Discord)",
      "Important Tools, Improvement Book, Prep Tracker",
      "Prerequisite Mapping, Study Sequence",
      "Top Tests (25 Full Syllabus Mocks)",
      "Timer, Coins, Leaderboard, To-Do List & NCERT Library"
    );
  }
  if (p.mentorship_tier === "a" || p.features?.mentorship_a) {
    bullets.push(
      "1:1 mentorship with GMC & NIT student mentors",
      "Dedicated WhatsApp group",
      "Weekly student progress report",
      "Parent report every 15 days",
      "Weekly 1:1 review call"
    );
  }
  if (p.mentorship_tier === "b" || p.features?.mentorship_b) {
    bullets.push(
      "1:1 mentorship with AIIMS · IIT Delhi · IIT Bombay · ISI Kolkata mentors",
      "Dedicated WhatsApp group",
      "Weekly student progress report",
      "Parent report every 15 days",
      "Weekly 1:1 review call"
    );
  }
  if (!bullets.length) bullets.push("7-day trial access");
  return bullets;
}

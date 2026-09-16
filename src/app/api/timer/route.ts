import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";

const startSchema = z.object({
  subject_id: z.string().uuid().optional().nullable(),
  focus_lock: z.boolean().optional(),
  notes: z.string().max(500).optional().nullable(),
});

const activitySchema = z.object({
  activity_type: z.enum([
    "lecture",
    "practice",
    "pyq",
    "quiz",
    "test",
    "originals",
    "ncert",
    "other",
  ]),
  label: z.string().min(1).max(300),
  subject_id: z.string().uuid().optional().nullable(),
  duration_sec: z.number().int().nonnegative().default(0),
  questions_solved: z.number().int().nonnegative().default(0),
  meta: z.record(z.unknown()).optional(),
});

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const url = new URL(req.url);
    const day = url.searchParams.get("day") || new Date().toISOString().slice(0, 10);
    const dayStart = `${day}T00:00:00.000Z`;
    const dayEnd = `${day}T23:59:59.999Z`;

    const { data: sessions, error: sessionErr } = await supabase
      .from("study_sessions")
      .select("*")
      .eq("user_id", profile.id)
      .gte("started_at", dayStart)
      .lte("started_at", dayEnd)
      .order("started_at", { ascending: false });
    if (sessionErr) {
      return json({
        day,
        running_session: null,
        subject_totals_sec: {},
        sessions: [],
        activities: [],
      });
    }

    const { data: activities } = await supabase
      .from("study_session_activities")
      .select("*")
      .eq("user_id", profile.id)
      .gte("created_at", dayStart)
      .lte("created_at", dayEnd)
      .order("created_at", { ascending: false });

    const bySubject: Record<string, number> = {};
    for (const s of sessions ?? []) {
      const key = s.subject_id || "unspecified";
      bySubject[key] = (bySubject[key] || 0) + (s.duration_sec || 0);
    }

    const { data: running } = await supabase
      .from("study_sessions")
      .select("*")
      .eq("user_id", profile.id)
      .eq("status", "running")
      .maybeSingle();

    return json({
      day,
      running_session: running,
      subject_totals_sec: bySubject,
      sessions: sessions ?? [],
      activities: activities ?? [],
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const body = startSchema.parse(await req.json().catch(() => ({})));

    const { data: existing } = await supabase
      .from("study_sessions")
      .select("id")
      .eq("user_id", profile.id)
      .eq("status", "running")
      .maybeSingle();
    if (existing) {
      throw new ApiError(400, "session_running", "Stop the current timer before starting a new one");
    }

    const { data, error } = await supabase
      .from("study_sessions")
      .insert({
        user_id: profile.id,
        subject_id: body.subject_id ?? null,
        focus_lock: body.focus_lock ?? false,
        notes: body.notes ?? null,
        status: "running",
      })
      .select("*")
      .single();
    if (error) throw error;
    return json({ session: data }, 201);
  } catch (err) {
    return handleError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { supabase, profile } = await requireProfile();
    const payload = await req.json();
    const action = payload.action as "stop" | "activity" | "toggle_focus";

    if (action === "activity") {
      const body = activitySchema.parse(payload);
      const { data: running } = await supabase
        .from("study_sessions")
        .select("id")
        .eq("user_id", profile.id)
        .eq("status", "running")
        .maybeSingle();
      if (!running) throw new ApiError(400, "no_session", "No running timer session");

      const { data, error } = await supabase
        .from("study_session_activities")
        .insert({
          session_id: running.id,
          user_id: profile.id,
          subject_id: body.subject_id ?? null,
          activity_type: body.activity_type,
          label: body.label,
          duration_sec: body.duration_sec,
          questions_solved: body.questions_solved,
          meta: body.meta ?? {},
        })
        .select("*")
        .single();
      if (error) throw error;
      return json({ activity: data });
    }

    const { data: running, error: rErr } = await supabase
      .from("study_sessions")
      .select("*")
      .eq("user_id", profile.id)
      .eq("status", "running")
      .maybeSingle();
    if (rErr) throw rErr;
    if (!running) throw new ApiError(404, "no_session", "No running timer session");

    if (action === "toggle_focus") {
      const { data, error } = await supabase
        .from("study_sessions")
        .update({ focus_lock: !running.focus_lock })
        .eq("id", running.id)
        .select("*")
        .single();
      if (error) throw error;
      return json({ session: data });
    }

    // stop
    const ended = new Date();
    const duration = Math.max(
      0,
      Math.floor((ended.getTime() - new Date(running.started_at).getTime()) / 1000)
    );
    const { data, error } = await supabase
      .from("study_sessions")
      .update({
        status: "stopped",
        ended_at: ended.toISOString(),
        duration_sec: duration,
        focus_lock: false,
      })
      .eq("id", running.id)
      .select("*")
      .single();
    if (error) throw error;
    return json({ session: data });
  } catch (err) {
    return handleError(err);
  }
}

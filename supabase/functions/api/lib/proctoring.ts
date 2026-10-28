import { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/types";

const VIOLATION_EVENTS = new Set([
  "face_missing",
  "tab_switch",
  "multiple_faces",
  "audio_detected",
]);

export function violationLimit() {
  return Number(process.env.PROCTORING_VIOLATION_LIMIT || 5);
}

export function warningLimit() {
  return Number(process.env.PROCTORING_WARNING_LIMIT || 3);
}

export function softLockEnabled() {
  return (process.env.PROCTORING_SOFT_LOCK || "true").toLowerCase() !== "false";
}

export function autoSubmitOnLimit() {
  return (process.env.PROCTORING_AUTO_SUBMIT || "false").toLowerCase() === "true";
}

export async function getProctoringGuard(supabase: SupabaseClient, attemptId: string) {
  const { data: session } = await supabase
    .from("proctoring_sessions")
    .select("*")
    .eq("attempt_id", attemptId)
    .maybeSingle();

  if (!session) {
    return { required: false, locked: false, warned: false, session: null as null };
  }

  const limit = violationLimit();
  const warned = session.violation_count >= warningLimit();
  const locked = softLockEnabled() && session.violation_count >= limit;
  return {
    required: true,
    locked,
    warned,
    session,
    violation_count: session.violation_count,
    violation_limit: limit,
    warning_limit: warningLimit(),
  };
}

export async function startProctoringSession(
  supabase: SupabaseClient,
  attemptId: string,
  userId: string
) {
  const { data: existing } = await supabase
    .from("proctoring_sessions")
    .select("*")
    .eq("attempt_id", attemptId)
    .maybeSingle();
  if (existing) return existing;

  const { data, error } = await supabase
    .from("proctoring_sessions")
    .insert({ attempt_id: attemptId, user_id: userId })
    .select("*")
    .single();
  if (error) throw error;

  await supabase.from("proctoring_events").insert({
    session_id: data.id,
    event_type: "session_start",
    payload: {},
  });

  return data;
}

export async function recordProctoringEvent(
  supabase: SupabaseClient,
  sessionId: string,
  eventType: string,
  payload: Record<string, unknown> = {}
) {
  const { data: session, error: sessionError } = await supabase
    .from("proctoring_sessions")
    .select("*")
    .eq("id", sessionId)
    .single();
  if (sessionError || !session) {
    throw new ApiError(404, "proctoring_session_not_found", "Proctoring session not found");
  }
  if (session.status === "ended") {
    throw new ApiError(400, "proctoring_ended", "Proctoring session has ended");
  }

  const { data: event, error } = await supabase
    .from("proctoring_events")
    .insert({ session_id: sessionId, event_type: eventType, payload })
    .select("*")
    .single();
  if (error) throw error;

  let violationCount = session.violation_count;
  let status = session.status;

  if (VIOLATION_EVENTS.has(eventType)) {
    violationCount += 1;
    if (violationCount >= violationLimit()) {
      status = "flagged";
    }
  }

  if (violationCount !== session.violation_count || status !== session.status) {
    await supabase
      .from("proctoring_sessions")
      .update({ violation_count: violationCount, status })
      .eq("id", sessionId);

    if (status === "flagged") {
      await supabase
        .from("attempts")
        .update({ proctoring_status: "flagged" })
        .eq("id", session.attempt_id);
    }
  }

  const warned = violationCount >= warningLimit();
  const locked = softLockEnabled() && violationCount >= violationLimit();

  return {
    event,
    violation_count: violationCount,
    status,
    flagged: status === "flagged",
    warned,
    locked,
    auto_submit: locked && autoSubmitOnLimit(),
  };
}

export async function finalizeProctoringSession(attemptId: string) {
  const admin = createAdminClient();
  const { data: session } = await admin
    .from("proctoring_sessions")
    .select("*")
    .eq("attempt_id", attemptId)
    .maybeSingle();
  if (!session || session.status === "ended") return null;

  const proctoringStatus =
    session.violation_count >= violationLimit() || session.status === "flagged"
      ? "flagged"
      : "clean";

  await admin.from("proctoring_events").insert({
    session_id: session.id,
    event_type: "session_end",
    payload: { violation_count: session.violation_count },
  });

  await admin
    .from("proctoring_sessions")
    .update({ status: "ended", ended_at: new Date().toISOString() })
    .eq("id", session.id);

  await admin.from("attempts").update({ proctoring_status: proctoringStatus }).eq("id", attemptId);

  return { proctoring_status: proctoringStatus, violation_count: session.violation_count };
}

export async function createProctoringSnapshotUrl(
  sessionId: string,
  userId: string,
  extension = "jpg"
) {
  const admin = createAdminClient();
  const bucket = process.env.PROCTORING_BUCKET || "axiom-proctoring";
  const ttl = Number(process.env.SIGNED_URL_TTL_SECONDS || 300);
  const path = `${userId}/${sessionId}/${Date.now()}.${extension}`;

  const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) {
    throw new ApiError(500, "snapshot_url_failed", error?.message || "Could not create upload URL");
  }

  return { upload_url: data.signedUrl, storage_path: path, expires_in: ttl };
}

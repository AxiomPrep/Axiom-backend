import { headers } from "next/headers";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, Profile, UserRole } from "@/lib/types";

export async function requireUser() {
  const headerList = await headers();
  const authHeader = headerList.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return requireUserFromBearer(authHeader);
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new ApiError(401, "unauthorized", "Authentication required");
  }
  return { supabase, user: data.user };
}

async function loadOrCreateProfile(
  supabase: SupabaseClient,
  user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }
): Promise<Profile> {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!error && profile) return profile as Profile;

  const admin = createAdminClient();
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ||
    (user.user_metadata?.name as string | undefined) ||
    user.email?.split("@")[0] ||
    "Student";

  const { data: created, error: createErr } = await admin
    .from("profiles")
    .upsert(
      {
        id: user.id,
        email: user.email ?? null,
        full_name: fullName,
        role: "student",
      },
      { onConflict: "id" }
    )
    .select("*")
    .single();

  if (createErr || !created) {
    throw new ApiError(404, "profile_not_found", "Profile not found");
  }
  return created as Profile;
}

export async function requireProfile() {
  const { supabase, user } = await requireUser();
  const profile = await loadOrCreateProfile(supabase, user);
  return { supabase, user, profile };
}

export async function requireRole(roles: UserRole[]) {
  const ctx = await requireProfile();
  if (!roles.includes(ctx.profile.role)) {
    throw new ApiError(403, "forbidden", "Insufficient role");
  }
  return ctx;
}

export function seededAdminEmails() {
  const extra = (process.env.ADMIN_SEED_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set(["admin@axiomprep.com", ...extra]));
}

export function isSeededAdminEmail(email: string | null | undefined) {
  if (!email) return false;
  return seededAdminEmails().includes(email.trim().toLowerCase());
}

/** JWT admin role, or seeded admin email header used by the Netlify admin desk. */
export async function requireAdminAccess(req?: Request) {
  const headerList = await headers();
  const seedEmail = (
    req?.headers.get("x-admin-email") ||
    headerList.get("x-admin-email") ||
    headerList.get("X-Admin-Email") ||
    ""
  )
    .trim()
    .toLowerCase();
  if (seedEmail && isSeededAdminEmail(seedEmail)) {
    const admin = createAdminClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("*")
      .ilike("email", seedEmail)
      .maybeSingle();
    const resolved =
      (profile as Profile | null) ||
      ({
        id: "00000000-0000-0000-0000-000000000000",
        role: "admin",
        full_name: seedEmail.split("@")[0] || "Admin",
        email: seedEmail,
        phone: null,
        exam_track: "jee",
        avatar_url: null,
        created_at: new Date().toISOString(),
      } satisfies Profile);
    return { supabase: admin, user: { id: resolved.id, email: seedEmail }, profile: resolved, seeded: true };
  }

  return { ...(await requireRole(["admin"])), seeded: false };
}

export async function requireUserFromBearer(authHeader: string | null) {
  if (!authHeader?.startsWith("Bearer ")) {
    throw new ApiError(401, "unauthorized", "Authentication required");
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.startsWith("google.")) {
    throw new ApiError(401, "unauthorized", "Invalid token");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const supabase = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    throw new ApiError(401, "unauthorized", "Invalid token");
  }
  return { supabase, user: data.user };
}

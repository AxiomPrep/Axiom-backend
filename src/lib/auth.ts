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

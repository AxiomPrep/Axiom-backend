import { headers } from "next/headers";
import { createServerSupabase } from "@/lib/supabase/server";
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

export async function requireProfile() {
  const { supabase, user } = await requireUser();
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (error || !profile) {
    throw new ApiError(404, "profile_not_found", "Profile not found");
  }
  return { supabase, user, profile: profile as Profile };
}

export async function requireRole(roles: UserRole[]) {
  const ctx = await requireProfile();
  if (!roles.includes(ctx.profile.role)) {
    throw new ApiError(403, "forbidden", "Insufficient role");
  }
  return ctx;
}

/** Bearer token support for mobile / non-cookie clients */
export async function requireUserFromBearer(authHeader: string | null) {
  if (!authHeader?.startsWith("Bearer ")) {
    throw new ApiError(401, "unauthorized", "Authentication required");
  }
  const token = authHeader.slice(7);
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const supabase = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new ApiError(401, "unauthorized", "Invalid token");
  }
  return { supabase, user: data.user };
}

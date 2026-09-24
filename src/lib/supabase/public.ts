import { createClient } from "@supabase/supabase-js";

export function createPublicAuthClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    throw new Error("Missing Supabase public env vars");
  }
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function authSessionJson(data: {
  user: {
    id: string;
    email?: string | null;
    user_metadata?: Record<string, unknown>;
  } | null;
  session: {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    expires_at?: number;
    token_type: string;
  } | null;
}) {
  return {
    access_token: data.session?.access_token ?? null,
    token: data.session?.access_token ?? null,
    jwt: data.session?.access_token ?? null,
    user: data.user
      ? {
          id: data.user.id,
          email: data.user.email ?? null,
          full_name:
            (data.user.user_metadata?.full_name as string | undefined) ??
            (data.user.user_metadata?.name as string | undefined) ??
            null,
        }
      : null,
    session: data.session
      ? {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_in: data.session.expires_in,
          expires_at: data.session.expires_at ?? null,
          token_type: data.session.token_type,
        }
      : null,
    needs_email_confirmation: Boolean(data.user && !data.session),
  };
}

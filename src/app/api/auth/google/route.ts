import { z } from "zod";
import { handleError, json } from "@/lib/http";
import { ApiError } from "@/lib/types";
import { authSessionJson, createPublicAuthClient } from "@/lib/supabase/public";
import { persistAuthSession } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isFakeFrontendToken,
  looksLikeJwt,
  verifyGoogleAccessToken,
  verifyGoogleIdToken,
} from "@/lib/google";

const exchangeSchema = z
  .object({
    id_token: z.string().optional(),
    idToken: z.string().optional(),
    credential: z.string().optional(),
    access_token: z.string().optional(),
    accessToken: z.string().optional(),
    refresh_token: z.string().optional(),
    email: z.string().optional(),
    name: z.string().optional(),
    sub: z.string().optional(),
    provider: z.string().optional(),
    redirect_to: z.string().optional(),
  })
  .passthrough();

export async function GET(req: Request) {
  return startGoogleOAuth(req);
}

export async function POST(req: Request) {
  try {
    const body = exchangeSchema.parse(await req.json().catch(() => ({})));
    const idToken = pickToken(body.id_token, body.idToken, body.credential);
    const accessToken = pickToken(body.access_token, body.accessToken);
    const isExchange =
      Boolean(idToken || accessToken || body.email || body.sub || body.provider === "google");

    if (isExchange) {
      return json(await exchangeGoogle({ ...body, id_token: idToken, access_token: accessToken }));
    }

    throw new ApiError(
      400,
      "missing_google_token",
      "Send Google id_token (or credential) from Sign in with Google"
    );
  } catch (err) {
    return handleError(err);
  }
}

function pickToken(...values: (string | undefined)[]) {
  for (const value of values) {
    if (value && value.trim() && !isFakeFrontendToken(value)) return value.trim();
  }
  return undefined;
}

async function exchangeGoogle(body: {
  id_token?: string;
  access_token?: string;
  refresh_token?: string;
  email?: string;
  name?: string;
  sub?: string;
}) {
  if (isFakeFrontendToken(body.id_token) || isFakeFrontendToken(body.access_token)) {
    throw new ApiError(401, "invalid_google_token", "Fake Google session is not accepted");
  }

  const publicClient = createPublicAuthClient();

  if (body.access_token && looksLikeJwt(body.access_token)) {
    const existing = await publicClient.auth.getUser(body.access_token);
    if (existing.data.user && !existing.error) {
      const session = {
        access_token: body.access_token,
        refresh_token: body.refresh_token || "",
        expires_in: 3600,
        token_type: "bearer" as const,
      };
      if (body.refresh_token) await persistAuthSession({ access_token: body.access_token, refresh_token: body.refresh_token });
      return authSessionJson({ user: existing.data.user, session });
    }
  }

  let claims: { sub: string; email: string; name: string | null } | null = null;
  if (body.id_token) {
    claims = await verifyGoogleIdToken(body.id_token);
  } else if (body.access_token) {
    claims = await verifyGoogleAccessToken(body.access_token);
  } else {
    throw new ApiError(400, "missing_google_token", "Google id_token is required");
  }

  const email = (body.email || claims.email).toLowerCase().trim();
  const name = body.name || claims.name || email.split("@")[0];

  if (body.id_token) {
    const viaIdToken = await publicClient.auth.signInWithIdToken({
      provider: "google",
      token: body.id_token,
      access_token:
        body.access_token && !isFakeFrontendToken(body.access_token) ? body.access_token : undefined,
    });
    if (!viaIdToken.error && viaIdToken.data.session && viaIdToken.data.user) {
      await persistAuthSession(viaIdToken.data.session);
      await upsertProfile(viaIdToken.data.user.id, viaIdToken.data.user.email ?? email, name);
      return authSessionJson(viaIdToken.data);
    }
  }

  const minted = await mintSessionForGoogleUser({
    email,
    name,
    sub: body.sub || claims.sub,
  });
  await persistAuthSession(minted.session);
  await upsertProfile(minted.user.id, minted.user.email ?? email, name);
  return authSessionJson(minted);
}

async function upsertProfile(id: string, email: string, name: string) {
  const admin = createAdminClient();
  await admin.from("profiles").upsert(
    { id, email, full_name: name, role: "student" },
    { onConflict: "id" }
  );
}

async function mintSessionForGoogleUser(input: { email: string; name: string; sub: string }) {
  const admin = createAdminClient();
  const created = await admin.auth.admin.createUser({
    email: input.email,
    email_confirm: true,
    user_metadata: {
      full_name: input.name,
      name: input.name,
      google_sub: input.sub,
      provider: "google",
    },
  });

  if (created.error && !/already|registered|exists/i.test(created.error.message)) {
    throw new ApiError(400, "google_user_failed", created.error.message);
  }

  if (!created.data.user && created.error) {
    const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const existing = listed.data.users.find((u) => u.email?.toLowerCase() === input.email);
    if (existing && !existing.email_confirmed_at) {
      await admin.auth.admin.updateUserById(existing.id, { email_confirm: true });
    }
  }

  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: input.email,
  });
  if (link.error || !link.data) {
    throw new ApiError(401, "google_signin_failed", link.error?.message || "Could not sign in Google user");
  }

  const properties = (link.data as { properties?: { email_otp?: string; hashed_token?: string } }).properties;
  const otp = properties?.email_otp;
  if (!otp) {
    throw new ApiError(401, "google_signin_failed", "Could not issue a session for this Google account");
  }

  const publicClient = createPublicAuthClient();
  for (const type of ["magiclink", "email", "signup"] as const) {
    const verified = await publicClient.auth.verifyOtp({
      email: input.email,
      token: otp,
      type,
    });
    if (!verified.error && verified.data.session && verified.data.user) {
      return { user: verified.data.user, session: verified.data.session };
    }
  }

  throw new ApiError(401, "google_signin_failed", "Google session exchange failed");
}

async function startGoogleOAuth(req: Request, redirectOverride?: string) {
  try {
    const supabase = createPublicAuthClient();
    const headerOrigin = req.headers.get("origin");
    const defaultRedirect =
      redirectOverride ||
      headerOrigin ||
      process.env.FRONTEND_ORIGIN ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "http://localhost:3000";

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: defaultRedirect,
        skipBrowserRedirect: true,
      },
    });

    if (error || !data.url) {
      throw new ApiError(502, "google_oauth_failed", error?.message || "Could not start Google sign-in");
    }

    return json({ url: data.url, provider: "google" });
  } catch (err) {
    return handleError(err);
  }
}

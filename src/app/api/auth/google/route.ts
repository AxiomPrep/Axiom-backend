import { randomBytes } from "crypto";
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
    token: z.string().optional(),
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
    const idToken = pickToken(body.id_token, body.idToken, body.credential, looksLikeJwt(body.token || "") ? body.token : undefined);
    const accessToken = pickToken(body.access_token, body.accessToken);
    const provided = [body.id_token, body.idToken, body.credential, body.access_token, body.accessToken, body.token];
    const onlyFake = provided.some(Boolean) && provided.filter(Boolean).every((v) => isFakeFrontendToken(v));
    if (onlyFake) {
      throw new ApiError(
        401,
        "fake_google_session",
        "Send Google credential/id_token JWT, not a google.* placeholder"
      );
    }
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
      if (body.refresh_token) {
        try {
          await persistAuthSession({ access_token: body.access_token, refresh_token: body.refresh_token });
        } catch {
          /* Bearer token is enough */
        }
      }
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
      try {
        await persistAuthSession(viaIdToken.data.session);
      } catch {
        /* Bearer token is enough */
      }
      await upsertProfile(viaIdToken.data.user.id, viaIdToken.data.user.email ?? email, name);
      return authSessionJson(viaIdToken.data);
    }
  }

  const minted = await mintSessionForGoogleUser({
    email,
    name,
    sub: body.sub || claims.sub,
  });
  const session = minted.session;
  if (!session?.access_token || !minted.user) {
    throw new ApiError(401, "google_signin_failed", "Could not sign in this existing Google account");
  }
  try {
    await persistAuthSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token ?? "",
    });
  } catch {
    /* Bearer token is enough */
  }
  await upsertProfile(minted.user.id, minted.user.email ?? email, name);
  return authSessionJson({ user: minted.user, session });
}

async function upsertProfile(id: string, email: string, name: string) {
  const admin = createAdminClient();
  await admin.from("profiles").upsert(
    { id, email, full_name: name, role: "student" },
    { onConflict: "id" }
  );
}

type AuthUser = { id: string; email?: string | null };

async function findUserByEmail(email: string): Promise<AuthUser | null> {
  const admin = createAdminClient();
  const target = email.toLowerCase();
  const profile = await admin.from("profiles").select("id").eq("email", target).maybeSingle();
  if (profile.data?.id) {
    const byId = await admin.auth.admin.getUserById(profile.data.id);
    if (byId.data.user) return byId.data.user;
  }
  for (let page = 1; page <= 15; page += 1) {
    const listed = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (listed.error) break;
    const found = listed.data.users.find((u) => u.email?.toLowerCase() === target);
    if (found) return found;
    if (listed.data.users.length < 200) break;
  }
  return null;
}

async function verifyLinkSession(email: string, emailOtp?: string, hashedToken?: string, actionLink?: string) {
  const publicClient = createPublicAuthClient();
  const types = ["magiclink", "email", "recovery", "signup"] as const;
  if (emailOtp) {
    for (const type of types) {
      const verified = await publicClient.auth.verifyOtp({ email, token: emailOtp, type });
      if (!verified.error && verified.data.session && verified.data.user) return verified.data;
    }
  }
  if (hashedToken) {
    for (const type of types) {
      const verified = await publicClient.auth.verifyOtp({ token_hash: hashedToken, type });
      if (!verified.error && verified.data.session && verified.data.user) return verified.data;
    }
  }
  const fromLink = tokenFromActionLink(actionLink);
  if (fromLink) {
    for (const type of types) {
      const asHash = await publicClient.auth.verifyOtp({ token_hash: fromLink, type });
      if (!asHash.error && asHash.data.session && asHash.data.user) return asHash.data;
      const asToken = await publicClient.auth.verifyOtp({ email, token: fromLink, type });
      if (!asToken.error && asToken.data.session && asToken.data.user) return asToken.data;
    }
  }
  return null;
}

function tokenFromActionLink(link?: string | null) {
  if (!link) return null;
  try {
    const url = new URL(link);
    return url.searchParams.get("token") || url.searchParams.get("token_hash");
  } catch {
    return null;
  }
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

  const existing = created.data.user || (await findUserByEmail(input.email));
  if (existing) {
    const meta = (existing as { user_metadata?: Record<string, unknown> }).user_metadata || {};
    await admin.auth.admin.updateUserById(existing.id, {
      email_confirm: true,
      user_metadata: {
        ...meta,
        full_name: input.name,
        name: input.name,
        google_sub: input.sub,
        provider: "google",
      },
    });
  }

  for (const genType of ["magiclink", "recovery"] as const) {
    const link = await admin.auth.admin.generateLink({ type: genType, email: input.email });
    if (link.error || !link.data) continue;
    const properties = (link.data as {
      properties?: { email_otp?: string; hashed_token?: string; action_link?: string };
    }).properties;
    const session = await verifyLinkSession(
      input.email,
      properties?.email_otp,
      properties?.hashed_token,
      properties?.action_link
    );
    if (session?.session && session.user) return session;
  }

  if (!existing) {
    throw new ApiError(401, "google_signin_failed", "Could not sign in this Google account");
  }

  const password = `${randomBytes(24).toString("base64url")}Aa1!`;
  const updated = await admin.auth.admin.updateUserById(existing.id, {
    password,
    email_confirm: true,
  });
  if (updated.error) {
    throw new ApiError(401, "google_signin_failed", updated.error.message);
  }

  const publicClient = createPublicAuthClient();
  const signed = await publicClient.auth.signInWithPassword({
    email: input.email,
    password,
  });
  if (!signed.data.session || !signed.data.user) {
    throw new ApiError(
      401,
      "google_signin_failed",
      signed.error?.message || "Could not sign in this existing Google account"
    );
  }
  return signed.data;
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

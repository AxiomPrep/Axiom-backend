import { ApiError } from "@/lib/types";

type GoogleTokenInfo = {
  aud?: string;
  iss?: string;
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  exp?: string;
};

function clientIds(): string[] {
  const extra = (process.env.GOOGLE_CLIENT_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(
    new Set([process.env.GOOGLE_CLIENT_ID, ...extra].filter((v): v is string => Boolean(v)))
  );
}

export function isFakeFrontendToken(value: string | undefined | null) {
  if (!value) return false;
  return value.startsWith("google.");
}

export async function verifyGoogleAccessToken(accessToken: string): Promise<{
  sub: string;
  email: string;
  name: string | null;
}> {
  if (isFakeFrontendToken(accessToken)) {
    throw new ApiError(401, "invalid_google_token", "Fake Google session is not accepted");
  }

  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const info = (await res.json()) as {
    sub?: string;
    email?: string;
    name?: string;
    email_verified?: boolean;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || info.error || !info.email || !info.sub) {
    throw new ApiError(401, "invalid_google_token", info.error_description || "Google access_token is invalid");
  }
  if (info.email_verified === false) {
    throw new ApiError(401, "unverified_google_email", "Google account email is not verified");
  }
  return { sub: info.sub, email: info.email, name: info.name || null };
}

export function looksLikeJwt(value: string) {
  return value.split(".").length === 3 && !value.startsWith("google.");
}

export async function verifyGoogleIdToken(idToken: string): Promise<{
  sub: string;
  email: string;
  name: string | null;
}> {
  if (isFakeFrontendToken(idToken)) {
    throw new ApiError(401, "invalid_google_token", "Fake Google session is not accepted");
  }

  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
  );
  const info = (await res.json()) as GoogleTokenInfo & { error?: string; error_description?: string };
  if (!res.ok || info.error) {
    throw new ApiError(401, "invalid_google_token", info.error_description || "Google id_token is invalid");
  }

  const allowed = clientIds();
  if (!allowed.length) {
    throw new ApiError(503, "google_unconfigured", "GOOGLE_CLIENT_ID is not set");
  }
  if (!info.aud || !allowed.includes(info.aud)) {
    throw new ApiError(401, "invalid_google_audience", "Google token audience does not match this app");
  }

  const issOk =
    info.iss === "https://accounts.google.com" || info.iss === "accounts.google.com";
  if (!issOk) {
    throw new ApiError(401, "invalid_google_token", "Google token issuer is invalid");
  }

  const exp = Number(info.exp || 0);
  if (exp && exp * 1000 < Date.now() - 30_000) {
    throw new ApiError(401, "invalid_google_token", "Google token has expired");
  }

  const verified = info.email_verified === true || info.email_verified === "true";
  if (!info.email || !verified) {
    throw new ApiError(401, "unverified_google_email", "Google account email is not verified");
  }

  if (!info.sub) {
    throw new ApiError(401, "invalid_google_token", "Google token is missing subject");
  }

  return {
    sub: info.sub,
    email: info.email,
    name: info.name || null,
  };
}

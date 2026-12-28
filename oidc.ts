import { NextRequest, NextResponse } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { jwtVerify, createRemoteJWKSet } from "jose";
const issuer = process.env.OIDC_ISSUER;
const client = process.env.OIDC_CLIENT_ID;
const origin = process.env.APP_ORIGIN;
const redirect_uri = origin + "/api/session/callback";
const endpoint = issuer + "/protocol/openid-connect/";
const options = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: origin?.startsWith("https:"),
  path: "/",
};
const random = () => randomBytes(32).toString("base64url");
export const interactive = !!(
  issuer &&
  client &&
  origin &&
  process.env.OIDC_JWKS &&
  process.env.OIDC_AUDIENCE
);
export async function session(req: NextRequest) {
  if (
    !interactive ||
    !client ||
    !issuer ||
    !origin ||
    (!options.secure && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))
  )
    return new Response(null, { status: 403 });
  const path = req.nextUrl.pathname;
  if (path === "/api/session/login") {
    const state = random(),
      verifier = random(),
      nonce = random();
    const url = new URL(endpoint + "auth");
    url.search = new URLSearchParams({
      client_id: client,
      response_type: "code",
      scope: "openid email",
      redirect_uri,
      state,
      nonce,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    const r = NextResponse.redirect(url);
    r.cookies.set("akteFlow", [state, verifier, nonce].join("."), {
      ...options,
      maxAge: 300,
    });
    return r;
  }
  if (path === "/api/session/logout") {
    if (req.headers.get("sec-fetch-site") !== "same-origin")
      return new Response(null, { status: 403 });
    const r = NextResponse.redirect(
      endpoint +
        "logout?" +
        new URLSearchParams({
          client_id: client,
          post_logout_redirect_uri: origin + "/",
        }),
    );
    r.cookies.delete("akteAccess");
    return r;
  }
  const [state, code_verifier, nonce] = (
    req.cookies.get("akteFlow")?.value || ""
  ).split(".");
  const code = req.nextUrl.searchParams.get("code");
  if (
    path !== "/api/session/callback" ||
    !code ||
    !state ||
    !nonce ||
    state !== req.nextUrl.searchParams.get("state")
  )
    return new Response(null, { status: 400 });
  const result = await fetch(endpoint + "token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: client,
      redirect_uri,
      grant_type: "authorization_code",
      code_verifier,
    }),
    cache: "no-store",
  });
  if (!result.ok) return new Response(null, { status: 403 });
  const tokens = await result.json();
  const { payload } = await jwtVerify(
    tokens.id_token,
    createRemoteJWKSet(new URL(process.env.OIDC_JWKS!)),
    { issuer, audience: client, algorithms: ["RS256"] },
  );
  if (payload.nonce !== nonce) return new Response(null, { status: 403 });
  const r = NextResponse.redirect(origin + "/");
  r.cookies.delete("akteFlow");
  r.cookies.set("akteAccess", tokens.access_token, {
    ...options,
    maxAge: tokens.expires_in,
  });
  return r;
}

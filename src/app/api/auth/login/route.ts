import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE,
  DEFAULT_OAUTH_SCOPE,
  isOAuthConfigured,
} from "../../../../lib/auth";

// Kick off the GitHub OAuth web flow. Redirects the visitor to GitHub to
// authorize this app, with a CSRF `state` stashed in a short-lived cookie.
export async function GET(request: NextRequest) {
  if (!isOAuthConfigured()) {
    const origin = request.nextUrl.origin;
    return NextResponse.redirect(`${origin}/?auth=unconfigured`);
  }

  const origin = request.nextUrl.origin;
  const redirectUri = `${origin}/api/auth/callback`;
  const scope = process.env.GITHUB_OAUTH_SCOPE ?? DEFAULT_OAUTH_SCOPE;
  const state = crypto.randomUUID();

  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", process.env.GITHUB_OAUTH_CLIENT_ID!);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("scope", scope);
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("allow_signup", "true");

  const res = NextResponse.redirect(authorize.toString());
  res.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return res;
}

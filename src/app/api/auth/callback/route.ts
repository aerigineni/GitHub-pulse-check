import { NextRequest, NextResponse } from "next/server";
import {
  GH_TOKEN_COOKIE,
  GH_LOGIN_COOKIE,
  OAUTH_STATE_COOKIE,
} from "../../../../lib/auth";

// GitHub redirects back here with `code` + `state`. We verify the CSRF state,
// exchange the code for an access token, look up the login, and persist both
// in cookies before returning the visitor to the app.
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const origin = url.origin;
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;

  const fail = (reason: string) =>
    NextResponse.redirect(`${origin}/?auth=error&reason=${reason}`);

  if (!code || !state || !cookieState || state !== cookieState) {
    return fail("state");
  }

  try {
    const tokenRes = await fetch(
      "https://github.com/login/oauth/access_token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          client_id: process.env.GITHUB_OAUTH_CLIENT_ID,
          client_secret: process.env.GITHUB_OAUTH_CLIENT_SECRET,
          code,
          redirect_uri: `${origin}/api/auth/callback`,
        }),
      }
    );
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
    };
    const accessToken = tokenJson.access_token;
    if (!accessToken) return fail("token");

    // Resolve the login for display (best-effort).
    let login = "";
    try {
      const me = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
        },
      });
      if (me.ok) login = ((await me.json()) as { login?: string }).login ?? "";
    } catch {
      /* non-fatal */
    }

    const secure = process.env.NODE_ENV === "production";
    const res = NextResponse.redirect(`${origin}/?auth=connected`);
    res.cookies.set(GH_TOKEN_COOKIE, accessToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    res.cookies.set(GH_LOGIN_COOKIE, login, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    res.cookies.delete(OAUTH_STATE_COOKIE);
    return res;
  } catch (err) {
    console.error("OAuth callback failed:", err);
    return fail("exchange");
  }
}

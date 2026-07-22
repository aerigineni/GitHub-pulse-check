import { cookies } from "next/headers";

/**
 * Minimal GitHub OAuth session handling.
 *
 * A signed-in visitor's access token lives in an httpOnly cookie (never exposed
 * to client JS). All GitHub calls (listing repos, syncing) resolve a token in
 * this order: the visitor's session token, then the server's GITHUB_ACCESS_TOKEN
 * fallback (so the public-repo demo works before anyone connects).
 */
export const GH_TOKEN_COOKIE = "gh_token";
export const GH_LOGIN_COOKIE = "gh_login";
export const OAUTH_STATE_COOKIE = "gh_oauth_state";

/** Default scopes: identify the user + read their repos (incl. private). */
export const DEFAULT_OAUTH_SCOPE = "read:user,repo";

/** The token for the currently signed-in visitor, if any. */
export async function getSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(GH_TOKEN_COOKIE)?.value ?? null;
}

/** The signed-in visitor's GitHub login, if any. */
export async function getSessionLogin(): Promise<string | null> {
  const store = await cookies();
  return store.get(GH_LOGIN_COOKIE)?.value ?? null;
}

/** Session token if signed in, otherwise the shared server token (may be null). */
export async function getEffectiveToken(): Promise<string | null> {
  return (await getSessionToken()) ?? process.env.GITHUB_ACCESS_TOKEN ?? null;
}

/** Whether GitHub OAuth is configured on this deployment. */
export function isOAuthConfigured(): boolean {
  return Boolean(
    process.env.GITHUB_OAUTH_CLIENT_ID && process.env.GITHUB_OAUTH_CLIENT_SECRET
  );
}

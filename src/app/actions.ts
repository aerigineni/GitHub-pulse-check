"use server";

import { Octokit } from "@octokit/rest";
import { cookies } from "next/headers";
import { githubSyncTask } from "../trigger/githubSync";
import { routeQuery } from "../lib/router";
import {
  getSessionToken,
  getSessionLogin,
  getEffectiveToken,
  isOAuthConfigured,
  GH_TOKEN_COOKIE,
  GH_LOGIN_COOKIE,
} from "../lib/auth";
import {
  getSummary,
  getContributors,
  getHeatmap,
  getHotspots,
  getPRTimeline,
  repoHasData,
} from "../lib/analytics";
import { formatDuration } from "../lib/utils";
import type { DashboardData, DashboardPayload, StatChip } from "../lib/types";

/** Parse "facebook/react" (or a full URL) into owner/repo. */
function parseRepo(input: string): { owner: string; repo: string } | null {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
  const [owner, repo] = cleaned.split("/");
  if (!owner || !repo) return null;
  return { owner, repo };
}

export interface SyncResult {
  success: boolean;
  message?: string;
  error?: string;
  runId?: string;
  repository?: string;
}

/** Kick off a background Trigger.dev sync for a public repo. */
export async function startRepositorySync(
  repositoryInput: string
): Promise<SyncResult> {
  const parsed = parseRepo(repositoryInput);
  if (!parsed) {
    return {
      success: false,
      error: "Enter a repo as owner/name, e.g. facebook/react.",
    };
  }

  // Use the visitor's token if connected (needed for their private repos),
  // else the shared server token (enough for public repos).
  const token = await getEffectiveToken();
  if (!token) {
    return {
      success: false,
      error:
        "Connect your GitHub account (or set GITHUB_ACCESS_TOKEN) before syncing.",
    };
  }

  try {
    const handle = await githubSyncTask.trigger({
      owner: parsed.owner,
      repo: parsed.repo,
      token,
    });
    return {
      success: true,
      message: `Sync started for ${parsed.owner}/${parsed.repo}.`,
      runId: handle.id,
      repository: `${parsed.owner}/${parsed.repo}`,
    };
  } catch (error) {
    console.error("Failed to trigger sync:", error);
    return {
      success: false,
      error:
        "Could not start the background sync. Is TRIGGER_SECRET_KEY set and `trigger.dev dev` running?",
    };
  }
}

export interface RepoItem {
  full_name: string;
  description: string | null;
  private: boolean;
  stars: number;
  language: string | null;
  updated_at: string | null;
}

export interface AuthStatus {
  connected: boolean;
  login: string | null;
  oauthConfigured: boolean;
}

/** Report whether the current visitor has connected their GitHub account. */
export async function getAuthStatus(): Promise<AuthStatus> {
  const token = await getSessionToken();
  const login = await getSessionLogin();
  return {
    connected: Boolean(token),
    login: login || null,
    oauthConfigured: isOAuthConfigured(),
  };
}

/** Clear the current visitor's GitHub session. */
export async function disconnectGitHub(): Promise<void> {
  const store = await cookies();
  store.delete(GH_TOKEN_COOKIE);
  store.delete(GH_LOGIN_COOKIE);
}

/**
 * List the repositories for the *connected* GitHub account (via the visitor's
 * OAuth session token). We intentionally do NOT fall back to the shared server
 * token here — otherwise every anonymous visitor would see the deployer's
 * private repo names. Syncing public repos still works without connecting.
 */
export async function listMyRepos(): Promise<{
  repos: RepoItem[];
  login?: string;
  needsAuth?: boolean;
  error?: string;
}> {
  const token = await getSessionToken();
  if (!token) {
    return { repos: [], needsAuth: true };
  }

  try {
    const octokit = new Octokit({ auth: token });
    const [{ data: me }, { data: repos }] = await Promise.all([
      octokit.users.getAuthenticated(),
      octokit.repos.listForAuthenticatedUser({
        sort: "updated",
        per_page: 50,
        affiliation: "owner,collaborator,organization_member",
      }),
    ]);

    return {
      login: me.login,
      repos: repos.map((r) => ({
        full_name: r.full_name,
        description: r.description,
        private: r.private,
        stars: r.stargazers_count ?? 0,
        language: r.language ?? null,
        updated_at: r.updated_at ?? null,
      })),
    };
  } catch (error) {
    console.error("listMyRepos failed:", error);
    return {
      repos: [],
      error:
        "Could not list your repos. Try reconnecting your GitHub account.",
    };
  }
}

/** Cheap check: does ClickHouse already have data for this repo? */
export async function getRepoStatus(
  repositoryInput: string
): Promise<{ ready: boolean; repository: string | null }> {
  const parsed = parseRepo(repositoryInput);
  if (!parsed) return { ready: false, repository: null };
  const repository = `${parsed.owner}/${parsed.repo}`;
  try {
    const ready = await repoHasData(repository);
    return { ready, repository };
  } catch {
    return { ready: false, repository };
  }
}

export interface AnalysisResult {
  success: boolean;
  needsSync?: boolean;
  error?: string;
  payload?: DashboardPayload;
}

/**
 * The core "chat" endpoint: takes a repo + a natural-language question, routes
 * it to the relevant analytical panels, runs the ClickHouse queries, and
 * returns a fully-structured dashboard payload (never a wall of text).
 */
export async function runAnalysis(
  repositoryInput: string,
  query: string
): Promise<AnalysisResult> {
  const parsed = parseRepo(repositoryInput);
  if (!parsed) {
    return { success: false, error: "Enter a repo as owner/name." };
  }
  const repository = `${parsed.owner}/${parsed.repo}`;

  try {
    if (!(await repoHasData(repository))) {
      return { success: false, needsSync: true };
    }

    // Fetch the contributor leaderboard first so the router can resolve any
    // author named in the query, then fetch the (optionally author-filtered)
    // panels in parallel.
    const contributors = await getContributors(repository);
    const route = routeQuery(query || "", contributors.map((c) => c.author));
    const focus = route.focusAuthor;

    const [summary, heatmap, hotspots, timeline] = await Promise.all([
      getSummary(repository),
      getHeatmap(repository, focus),
      getHotspots(repository, focus),
      getPRTimeline(repository, focus),
    ]);

    const data: DashboardData = {
      summary,
      contributors,
      heatmap,
      hotspots,
      timeline,
    };
    const chips = buildChips(data);

    const payload: DashboardPayload = {
      repository,
      headline: route.headline,
      panels: route.panels,
      focusAuthor: focus,
      chips,
      data,
    };
    return { success: true, payload };
  } catch (error) {
    console.error("Analysis failed:", error);
    return {
      success: false,
      error:
        "Analysis query failed. Check the ClickHouse connection and that the schema exists (npm run db:setup).",
    };
  }
}

/** Derive the metric chips shown above the charts (numbers, not prose). */
function buildChips(data: {
  summary: import("../lib/types").RepoSummary;
}): StatChip[] {
  const s = data.summary;
  const noPRs = s.totalPRs === 0;
  const mergeRate =
    s.totalPRs > 0 ? Math.round((s.mergedPRs / s.totalPRs) * 100) : 0;

  const chips: StatChip[] = [
    { label: "Commits", value: s.totalCommits.toLocaleString() },
    { label: "Contributors", value: s.contributors.toLocaleString() },
    {
      label: "Pull Requests",
      value: s.totalPRs.toLocaleString(),
      // When there are none, say so explicitly rather than a bare "0".
      hint: noPRs ? "None in synced window" : `${s.openPRs} open`,
    },
    // The PR-derived metrics are only meaningful once PRs exist. If none were
    // synced, show a clear context string instead of a stark "0%" / "—".
    noPRs
      ? {
          label: "Merge Rate",
          value: "—",
          hint: "No PRs recorded",
          tone: "default",
        }
      : {
          label: "Merge Rate",
          value: `${mergeRate}%`,
          hint: `${s.mergedPRs} of ${s.totalPRs} merged`,
          tone: mergeRate >= 60 ? "good" : mergeRate >= 30 ? "warn" : "bad",
        },
    noPRs
      ? {
          label: "Avg Time to Merge",
          value: "—",
          hint: "No PRs merged yet",
          tone: "default",
        }
      : {
          label: "Avg Time to Merge",
          value: formatDuration(s.avgTimeToMergeSeconds),
          hint:
            s.avgTimeToMergeSeconds == null ? "No merged PRs in window" : undefined,
          tone:
            s.avgTimeToMergeSeconds == null
              ? "default"
              : s.avgTimeToMergeSeconds < 60 * 60 * 24
                ? "good"
                : s.avgTimeToMergeSeconds < 60 * 60 * 24 * 4
                  ? "warn"
                  : "bad",
        },
    noPRs
      ? {
          label: "Median First Review",
          value: "—",
          hint: "No PRs to review",
          tone: "default",
        }
      : {
          label: "Median First Review",
          value: formatDuration(s.medianFirstReviewSeconds),
          hint:
            s.medianFirstReviewSeconds == null
              ? "No reviews recorded"
              : "PR opened → first review",
          tone:
            s.medianFirstReviewSeconds == null
              ? "default"
              : s.medianFirstReviewSeconds < 60 * 60 * 12
                ? "good"
                : s.medianFirstReviewSeconds < 60 * 60 * 48
                  ? "warn"
                  : "bad",
        },
  ];

  return chips;
}

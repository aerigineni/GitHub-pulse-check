import { Octokit } from "@octokit/rest";
import { clickhouseClient } from "./clickhouse";

/** Inputs for a repo sync. Limits keep us well under GitHub's rate limits. */
export interface IngestOptions {
  owner: string;
  repo: string;
  /**
   * GitHub token to authenticate with. Passed through from the triggering
   * request (the connected visitor's OAuth token). Falls back to the server's
   * GITHUB_ACCESS_TOKEN when omitted.
   */
  token?: string;
  /** Max commits to ingest (paginated, 100/page). Default 300. */
  maxCommits?: number;
  /** Max PRs to ingest (state=all, newest first). Default 100. */
  maxPRs?: number;
  /**
   * How many of the most-recent commits to pull file-level detail for.
   * Each needs its own API call, so this is bounded separately. Default 120.
   */
  fileDetailCommits?: number;
}

export interface IngestCounts {
  commits: number;
  fileChanges: number;
  prs: number;
  reviews: number;
}

type Logger = (msg: string) => void;

/** Convert an ISO timestamp to ClickHouse's `YYYY-MM-DD HH:MM:SS` DateTime format. */
export function toClickHouseDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace("T", " ");
}

/**
 * Core ingestion pipeline: fetch GitHub data (commits, file changes, PRs,
 * reviews) with bounded pagination and batch-insert into ClickHouse.
 *
 * This is engine-agnostic and framework-agnostic — the Trigger.dev task is a
 * thin wrapper that provides logging/metadata. Keeping it here makes the whole
 * data path unit-testable without the Trigger runtime.
 */
export async function ingestRepository(
  opts: IngestOptions,
  log: Logger = () => {}
): Promise<IngestCounts> {
  const {
    owner,
    repo,
    maxCommits = 300,
    maxPRs = 100,
    fileDetailCommits = 120,
  } = opts;

  if (!owner || !repo) throw new Error("Both `owner` and `repo` are required.");

  const repository = `${owner}/${repo}`;
  const octokit = new Octokit({
    auth: opts.token ?? process.env.GITHUB_ACCESS_TOKEN,
  });
  const counts: IngestCounts = { commits: 0, fileChanges: 0, prs: 0, reviews: 0 };

  // ---------------- PART 1: commits -> github_commits ----------------
  const collectedCommits: { sha: string; committed_at: string | null }[] = [];
  const commitPages = Math.ceil(maxCommits / 100);
  for (let page = 1; page <= commitPages; page++) {
    const { data: commits } = await octokit.repos.listCommits({
      owner,
      repo,
      per_page: 100,
      page,
    });
    if (commits.length === 0) break;

    const rows = commits.map((c) => {
      const committedAt = toClickHouseDate(c.commit.author?.date);
      collectedCommits.push({ sha: c.sha, committed_at: committedAt });
      return {
        commit_sha: c.sha,
        author_username: c.author?.login || c.commit.author?.name || "unknown",
        commit_message: (c.commit.message || "").slice(0, 2000),
        committed_at: committedAt,
        repository,
      };
    });

    await clickhouseClient.insert({
      table: "github_commits",
      values: rows,
      format: "JSONEachRow",
    });
    counts.commits += rows.length;
    log(`commits: +${rows.length} (page ${page}, total ${counts.commits})`);
    if (commits.length < 100) break;
  }

  // ---------- PART 2: per-commit file changes -> github_file_changes ----------
  const detailTargets = collectedCommits.slice(0, fileDetailCommits);
  for (const { sha, committed_at } of detailTargets) {
    try {
      const { data: full } = await octokit.repos.getCommit({ owner, repo, ref: sha });
      const files = full.files ?? [];
      if (files.length === 0) continue;

      const fileRows = files.map((f) => ({
        commit_sha: sha,
        filename: f.filename,
        status: f.status || "modified",
        additions: f.additions ?? 0,
        deletions: f.deletions ?? 0,
        changes: f.changes ?? 0,
        repository,
        committed_at: committed_at ?? toClickHouseDate(full.commit.author?.date),
      }));

      await clickhouseClient.insert({
        table: "github_file_changes",
        values: fileRows,
        format: "JSONEachRow",
      });
      counts.fileChanges += fileRows.length;
    } catch (err) {
      log(`skip file detail ${sha.slice(0, 7)}: ${String(err)}`);
    }
  }
  log(`file changes: ${counts.fileChanges} rows`);

  // ------ PART 3: PRs (+ reviews) -> github_pull_requests / _reviews ------
  const prPages = Math.ceil(maxPRs / 100);
  for (let page = 1; page <= prPages; page++) {
    const { data: prs } = await octokit.pulls.list({
      owner,
      repo,
      state: "all",
      sort: "created",
      direction: "desc",
      per_page: 100,
      page,
    });
    if (prs.length === 0) break;

    const prRows = prs.map((pr) => {
      const timeToMerge = pr.merged_at
        ? Math.floor(
            (new Date(pr.merged_at).getTime() -
              new Date(pr.created_at).getTime()) /
              1000
          )
        : null;
      return {
        pr_id: pr.id,
        number: pr.number,
        author_username: pr.user?.login || "unknown",
        title: (pr.title || "").slice(0, 1000),
        state: pr.merged_at ? "merged" : pr.state,
        created_at: toClickHouseDate(pr.created_at),
        closed_at: toClickHouseDate(pr.closed_at),
        merged_at: toClickHouseDate(pr.merged_at),
        time_to_merge_seconds: timeToMerge,
        repository,
      };
    });

    await clickhouseClient.insert({
      table: "github_pull_requests",
      values: prRows,
      format: "JSONEachRow",
    });
    counts.prs += prRows.length;

    for (const pr of prs) {
      try {
        const { data: reviews } = await octokit.pulls.listReviews({
          owner,
          repo,
          pull_number: pr.number,
          per_page: 100,
        });
        const reviewRows = reviews
          .filter((r) => r.submitted_at)
          .map((r) => ({
            review_id: r.id,
            pr_number: pr.number,
            reviewer_username: r.user?.login || "unknown",
            state: r.state || "COMMENTED",
            submitted_at: toClickHouseDate(r.submitted_at),
            repository,
          }));
        if (reviewRows.length > 0) {
          await clickhouseClient.insert({
            table: "github_pr_reviews",
            values: reviewRows,
            format: "JSONEachRow",
          });
          counts.reviews += reviewRows.length;
        }
      } catch (err) {
        log(`skip reviews PR #${pr.number}: ${String(err)}`);
      }
    }
    log(`prs: +${prRows.length} (page ${page}), reviews total ${counts.reviews}`);
    if (prs.length < 100) break;
  }

  log(
    `done ${repository}: ${counts.commits} commits, ${counts.fileChanges} file changes, ` +
      `${counts.prs} PRs, ${counts.reviews} reviews`
  );
  return counts;
}

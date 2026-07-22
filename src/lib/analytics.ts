import { clickhouseClient } from "./clickhouse";
import type {
  ContributorRow,
  DashboardData,
  HeatmapPoint,
  HotspotRow,
  PRTimelineRow,
  RepoSummary,
} from "./types";

/**
 * ClickHouse analytics queries.
 *
 * Notes on correctness:
 *  - The ReplacingMergeTree tables (commits, PRs, reviews) become
 *    SharedReplacingMergeTree on ClickHouse Cloud, which does NOT support the
 *    `FINAL` modifier. So instead of relying on FINAL to collapse duplicate
 *    rows from a re-sync, we dedup explicitly in-query via `GROUP BY` +
 *    `any()` (for immutable fields) or `argMax(col, _inserted_at)` (to keep the
 *    latest version of a mutable field like a PR's state).
 *  - `github_file_changes` is a plain MergeTree keyed for hotspot scans.
 *  - Every query is parameterized ({repository:String}) — no string interpolation.
 */

async function q<T>(
  query: string,
  params: Record<string, unknown>
): Promise<T[]> {
  const rs = await clickhouseClient.query({
    query,
    query_params: params,
    format: "JSONEachRow",
  });
  return rs.json<T>();
}

/** True if we have any commits for this repo (i.e. a sync has landed). */
export async function repoHasData(repository: string): Promise<boolean> {
  const rows = await q<{ n: string }>(
    `SELECT count() AS n FROM github_commits WHERE repository = {repository:String}`,
    { repository }
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

/**
 * Commit distribution across day-of-week × hour-of-day (a true 2D heatmap).
 * Optionally filtered to a single author for dynamic, query-focused views.
 */
export async function getHeatmap(
  repository: string,
  author?: string | null
): Promise<HeatmapPoint[]> {
  const authorFilter = author ? `WHERE author_username = {author:String}` : "";
  const rows = await q<{ day: number; hour: number; count: string }>(
    `
    WITH deduped AS (
      SELECT
        commit_sha,
        any(author_username) AS author_username,
        any(committed_at) AS committed_at
      FROM github_commits
      WHERE repository = {repository:String}
      GROUP BY commit_sha
    )
    SELECT
      toDayOfWeek(committed_at) AS day,
      toHour(committed_at) AS hour,
      count() AS count
    FROM deduped
    ${authorFilter}
    GROUP BY day, hour
    ORDER BY day, hour
    `,
    author ? { repository, author } : { repository }
  );
  return rows.map((r) => ({
    day: Number(r.day),
    hour: Number(r.hour),
    count: Number(r.count),
  }));
}

/** Contributor leaderboard — "who carried the team". */
export async function getContributors(
  repository: string
): Promise<ContributorRow[]> {
  const rows = await q<{
    author: string;
    commits: string;
    additions: string;
    deletions: string;
  }>(
    `
    WITH commit_authors AS (
      SELECT commit_sha, any(author_username) AS author
      FROM github_commits
      WHERE repository = {repository:String}
      GROUP BY commit_sha
    ),
    file_stats AS (
      SELECT commit_sha, sum(additions) AS additions, sum(deletions) AS deletions
      FROM github_file_changes
      WHERE repository = {repository:String}
      GROUP BY commit_sha
    )
    SELECT
      ca.author AS author,
      count() AS commits,
      sum(fs.additions) AS additions,
      sum(fs.deletions) AS deletions
    FROM commit_authors AS ca
    LEFT JOIN file_stats AS fs ON fs.commit_sha = ca.commit_sha
    GROUP BY author
    ORDER BY commits DESC
    LIMIT 10
    `,
    { repository }
  );
  return rows.map((r) => ({
    author: r.author,
    commits: Number(r.commits),
    additions: Number(r.additions),
    deletions: Number(r.deletions),
  }));
}

/**
 * Most-changed files — the codebase hotspots. Optionally scoped to the files
 * touched by a single author's commits (dynamic, query-focused view).
 */
export async function getHotspots(
  repository: string,
  author?: string | null
): Promise<HotspotRow[]> {
  const authorScope = author
    ? `AND commit_sha IN (
         SELECT commit_sha FROM github_commits
         WHERE repository = {repository:String} AND author_username = {author:String}
         GROUP BY commit_sha
       )`
    : "";
  const rows = await q<{
    filename: string;
    changes: string;
    additions: string;
    deletions: string;
    commits: string;
  }>(
    `
    SELECT
      filename,
      sum(changes) AS changes,
      sum(additions) AS additions,
      sum(deletions) AS deletions,
      uniqExact(commit_sha) AS commits
    FROM github_file_changes
    WHERE repository = {repository:String}
    ${authorScope}
    GROUP BY filename
    ORDER BY changes DESC
    LIMIT 40
    `,
    author ? { repository, author } : { repository }
  );
  return rows.map((r) => ({
    filename: r.filename,
    changes: Number(r.changes),
    additions: Number(r.additions),
    deletions: Number(r.deletions),
    commits: Number(r.commits),
  }));
}

/**
 * PR lifecycle timeline with first-review latency — the bottleneck view.
 * Optionally filtered to PRs opened by a single author.
 */
export async function getPRTimeline(
  repository: string,
  author?: string | null
): Promise<PRTimelineRow[]> {
  const authorFilter = author
    ? `AND author_username = {author:String}`
    : "";
  const rows = await q<{
    number: number;
    title: string;
    author: string;
    state: string;
    created_at: string;
    first_review_at: string | null;
    merged_at: string | null;
    closed_at: string | null;
    time_to_merge_seconds: number | null;
  }>(
    `
    WITH prs AS (
      SELECT
        number,
        argMax(title, _inserted_at) AS title,
        -- alias differs from the raw column so the WHERE filter below can
        -- reference the raw \`author_username\` without an aggregate clash.
        argMax(author_username, _inserted_at) AS pr_author,
        argMax(state, _inserted_at) AS state,
        argMax(created_at, _inserted_at) AS created_at,
        argMax(merged_at, _inserted_at) AS merged_at,
        argMax(closed_at, _inserted_at) AS closed_at,
        argMax(time_to_merge_seconds, _inserted_at) AS time_to_merge_seconds
      FROM github_pull_requests
      WHERE repository = {repository:String}
      ${authorFilter}
      GROUP BY number
    ),
    reviews AS (
      SELECT pr_number, min(submitted_at) AS first_review_at
      FROM github_pr_reviews
      WHERE repository = {repository:String}
      GROUP BY pr_number
    )
    SELECT
      p.number AS number,
      p.title AS title,
      p.pr_author AS author,
      p.state AS state,
      p.created_at AS created_at,
      r.first_review_at AS first_review_at,
      p.merged_at AS merged_at,
      p.closed_at AS closed_at,
      p.time_to_merge_seconds AS time_to_merge_seconds
    FROM prs AS p
    LEFT JOIN reviews AS r ON r.pr_number = p.number
    ORDER BY p.created_at DESC
    LIMIT 40
    `,
    author ? { repository, author } : { repository }
  );

  return rows.map((r) => {
    const ttfr =
      r.first_review_at && r.created_at
        ? Math.max(
            0,
            Math.floor(
              (new Date(r.first_review_at + "Z").getTime() -
                new Date(r.created_at + "Z").getTime()) /
                1000
            )
          )
        : null;
    return {
      number: r.number,
      title: r.title,
      author: r.author,
      state: r.state,
      created_at: r.created_at,
      first_review_at: r.first_review_at,
      merged_at: r.merged_at,
      closed_at: r.closed_at,
      time_to_merge_seconds: r.time_to_merge_seconds
        ? Number(r.time_to_merge_seconds)
        : null,
      time_to_first_review_seconds: ttfr,
    };
  });
}

/** Headline totals for the metric chips. */
export async function getSummary(repository: string): Promise<RepoSummary> {
  const commitAgg = await q<{
    total: string;
    contributors: string;
    first: string | null;
    last: string | null;
  }>(
    `
    WITH deduped AS (
      SELECT commit_sha, any(author_username) AS author_username, any(committed_at) AS committed_at
      FROM github_commits
      WHERE repository = {repository:String}
      GROUP BY commit_sha
    )
    SELECT
      count() AS total,
      uniqExact(author_username) AS contributors,
      min(committed_at) AS first,
      max(committed_at) AS last
    FROM deduped
    `,
    { repository }
  );

  const prAgg = await q<{
    total: string;
    merged: string;
    open: string;
    avg_merge: string | null;
  }>(
    `
    WITH p AS (
      SELECT
        number,
        argMax(state, _inserted_at) AS state,
        argMax(merged_at, _inserted_at) AS merged_at,
        argMax(time_to_merge_seconds, _inserted_at) AS time_to_merge_seconds
      FROM github_pull_requests
      WHERE repository = {repository:String}
      GROUP BY number
    )
    SELECT
      count() AS total,
      countIf(merged_at IS NOT NULL) AS merged,
      countIf(state = 'open') AS open,
      avg(time_to_merge_seconds) AS avg_merge
    FROM p
    `,
    { repository }
  );

  const reviewAgg = await q<{ median_first: string | null }>(
    `
    SELECT median(ttfr) AS median_first
    FROM (
      SELECT
        dateDiff('second', p.created_at, r.first_review_at) AS ttfr
      FROM (
        SELECT number, argMax(created_at, _inserted_at) AS created_at
        FROM github_pull_requests
        WHERE repository = {repository:String}
        GROUP BY number
      ) AS p
      INNER JOIN (
        SELECT pr_number, min(submitted_at) AS first_review_at
        FROM github_pr_reviews
        WHERE repository = {repository:String}
        GROUP BY pr_number
      ) AS r ON r.pr_number = p.number
      WHERE r.first_review_at >= p.created_at
    )
    `,
    { repository }
  );

  const c = commitAgg[0];
  const p = prAgg[0];
  const rv = reviewAgg[0];

  return {
    totalCommits: Number(c?.total ?? 0),
    contributors: Number(c?.contributors ?? 0),
    firstCommit: c?.first ?? null,
    lastCommit: c?.last ?? null,
    totalPRs: Number(p?.total ?? 0),
    mergedPRs: Number(p?.merged ?? 0),
    openPRs: Number(p?.open ?? 0),
    avgTimeToMergeSeconds: p?.avg_merge ? Number(p.avg_merge) : null,
    medianFirstReviewSeconds: rv?.median_first ? Number(rv.median_first) : null,
  };
}

/**
 * Fetch everything needed to render any dashboard panel in one shot.
 *
 * Summary + contributor leaderboard are always repo-wide (they give context).
 * The heatmap, hotspots and PR timeline honor `focusAuthor` so a targeted
 * question ("show me Jayden's hotspots") filters those charts dynamically.
 */
export async function getDashboardData(
  repository: string,
  focusAuthor?: string | null
): Promise<DashboardData> {
  const [summary, contributors, heatmap, hotspots, timeline] =
    await Promise.all([
      getSummary(repository),
      getContributors(repository),
      getHeatmap(repository, focusAuthor),
      getHotspots(repository, focusAuthor),
      getPRTimeline(repository, focusAuthor),
    ]);
  return { summary, contributors, heatmap, hotspots, timeline };
}

// Shared, serializable types passed from server actions to client components.
// Keep this file free of server-only imports so the client bundle stays clean.

export type PanelKind =
  | "contributors"
  | "heatmap"
  | "hotspots"
  | "bottlenecks";

export interface HeatmapPoint {
  /** ISO day of week: 1 = Monday … 7 = Sunday (ClickHouse toDayOfWeek). */
  day: number;
  /** Hour of day, 0–23 (UTC). */
  hour: number;
  count: number;
}

export interface ContributorRow {
  author: string;
  commits: number;
  additions: number;
  deletions: number;
}

export interface HotspotRow {
  filename: string;
  changes: number;
  additions: number;
  deletions: number;
  commits: number;
}

export interface PRTimelineRow {
  number: number;
  title: string;
  author: string;
  state: string;
  created_at: string;
  first_review_at: string | null;
  merged_at: string | null;
  closed_at: string | null;
  time_to_merge_seconds: number | null;
  time_to_first_review_seconds: number | null;
}

export interface RepoSummary {
  totalCommits: number;
  totalPRs: number;
  mergedPRs: number;
  openPRs: number;
  contributors: number;
  avgTimeToMergeSeconds: number | null;
  medianFirstReviewSeconds: number | null;
  firstCommit: string | null;
  lastCommit: string | null;
}

/** A single metric chip rendered above the charts (numbers, not prose). */
export interface StatChip {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "good" | "warn" | "bad";
}

export interface DashboardData {
  summary: RepoSummary;
  contributors: ContributorRow[];
  heatmap: HeatmapPoint[];
  hotspots: HotspotRow[];
  timeline: PRTimelineRow[];
}

/** The full payload a query resolves to — this IS the chat response. */
export interface DashboardPayload {
  repository: string;
  headline: string;
  /** Which panels to surface, in order, based on the user's question. */
  panels: PanelKind[];
  /** If the query targeted a specific author, the charts are filtered to them. */
  focusAuthor?: string | null;
  chips: StatChip[];
  data: DashboardData;
}

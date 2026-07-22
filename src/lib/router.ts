import type { PanelKind } from "./types";

/**
 * Lightweight, deterministic semantic router.
 *
 * We deliberately avoid a hard dependency on an external LLM so the demo runs
 * with zero extra keys and is reproducible. Each intent has a set of trigger
 * phrases; a question activates every intent it matches. If nothing matches we
 * fall back to the full "pulse check" (all four panels).
 *
 * To swap in an LLM later, replace `routeQuery` with a call that returns the
 * same `{ panels, headline }` shape — the rest of the pipeline is unchanged.
 */

interface Intent {
  panel: PanelKind;
  phrases: string[];
  headline: string;
}

const INTENTS: Intent[] = [
  {
    panel: "contributors",
    headline: "Who carried the team",
    phrases: [
      "who carried",
      "who did the most",
      "top contributor",
      "contributor",
      "most active",
      "who wrote",
      "leaderboard",
      "mvp",
      "productive",
      "author",
    ],
  },
  {
    panel: "heatmap",
    headline: "When the work happens",
    phrases: [
      "when",
      "what time",
      "hour",
      "time of day",
      "schedule",
      "heatmap",
      "activity",
      "night",
      "weekend",
      "cadence",
      "rhythm",
    ],
  },
  {
    panel: "hotspots",
    headline: "Where the codebase churns",
    phrases: [
      "hotspot",
      "file",
      "which part",
      "churn",
      "most changed",
      "dependency",
      "dependencies",
      "risky",
      "fragile",
      "codebase",
      "module",
      "refactor",
    ],
  },
  {
    panel: "bottlenecks",
    headline: "Where reviews get stuck",
    phrases: [
      "bottleneck",
      "review",
      "delay",
      "stuck",
      "slow",
      "merge",
      "pr ",
      "pull request",
      "timeline",
      "waiting",
      "blocked",
      "velocity",
      "throughput",
    ],
  },
];

const ALL_PANELS: PanelKind[] = [
  "contributors",
  "heatmap",
  "hotspots",
  "bottlenecks",
];

export interface RouteResult {
  panels: PanelKind[];
  headline: string;
  /** A specific author the question targets, if any (validated vs. the repo). */
  focusAuthor: string | null;
}

// Common words we never want to mistake for a GitHub username.
const STOPWORDS = new Set([
  "show","me","the","our","for","who","what","when","where","this","that",
  "week","last","month","year","day","days","most","team","give","and","are",
  "how","does","did","was","were","has","have","with","from","top","all",
  "pull","request","requests","review","reviews","commit","commits","file",
  "files","hotspot","hotspots","bottleneck","bottlenecks","activity","code",
  "repo","repository","carried","changed","author","authors","work","time",
]);

/**
 * Try to resolve a specific author the question targets, by matching tokens in
 * the query against the repo's known contributor logins. Handles possessives
 * ("Jayden's") and partial logins ("jayden" → "jaydenbojack").
 */
function extractAuthor(query: string, knownAuthors: string[]): string | null {
  if (knownAuthors.length === 0) return null;

  const tokens = query
    .toLowerCase()
    .replace(/['’]s\b/g, "") // strip possessive
    .split(/[^a-z0-9_-]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));

  let best: { author: string; score: number } | null = null;
  for (const author of knownAuthors) {
    const a = author.toLowerCase();
    for (const t of tokens) {
      let score = 0;
      if (a === t) score = 100;
      else if (a.includes(t)) score = t.length; // "jayden" ⊂ "jaydenbojack"
      else if (t.includes(a)) score = a.length;
      if (score > 0 && (!best || score > best.score)) {
        best = { author, score };
      }
    }
  }
  return best?.author ?? null;
}

export function routeQuery(
  query: string,
  knownAuthors: string[] = []
): RouteResult {
  const q = ` ${query.toLowerCase()} `;
  const matched: PanelKind[] = [];
  const headlines: string[] = [];

  for (const intent of INTENTS) {
    if (intent.phrases.some((p) => q.includes(p))) {
      matched.push(intent.panel);
      headlines.push(intent.headline);
    }
  }

  const focusAuthor = extractAuthor(query, knownAuthors);

  let panels: PanelKind[];
  let headline: string;

  if (matched.length === 0) {
    // Nothing specific matched. If they named an author, focus on that
    // person's footprint; otherwise show the full pulse check.
    panels = ALL_PANELS;
    headline = focusAuthor
      ? `@${focusAuthor}'s footprint`
      : "Full repository pulse check";
    return { panels, headline, focusAuthor };
  }

  // Preserve canonical panel order for a consistent layout.
  panels = ALL_PANELS.filter((p) => matched.includes(p));
  const base =
    headlines.length === 1
      ? headlines[0]
      : `${headlines.slice(0, -1).join(", ")} & ${headlines.slice(-1)}`;
  headline = focusAuthor ? `@${focusAuthor}: ${base.toLowerCase()}` : base;

  return { panels, headline, focusAuthor };
}

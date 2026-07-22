"use client";

import { useMemo, useState } from "react";
import { GitPullRequest, GitMerge, Clock, XCircle } from "lucide-react";
import type { PRTimelineRow } from "../../lib/types";
import { formatDuration } from "../../lib/utils";

interface Props {
  data: PRTimelineRow[];
  title?: string;
}

// ClickHouse DateTimes come back as "YYYY-MM-DD HH:MM:SS" (UTC). Parse as UTC.
function ts(s: string | null): number | null {
  if (!s) return null;
  const d = new Date(s.replace(" ", "T") + "Z");
  const t = d.getTime();
  return Number.isNaN(t) ? null : t;
}

export function PRTimeline({ data, title = "PR Review Bottlenecks" }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);

  const { rows, domainStart, domainEnd, ticks } = useMemo(() => {
    const withTimes = data
      .map((pr) => ({
        pr,
        created: ts(pr.created_at),
        firstReview: ts(pr.first_review_at),
        end: ts(pr.merged_at) ?? ts(pr.closed_at),
      }))
      .filter((r) => r.created != null) as {
      pr: PRTimelineRow;
      created: number;
      firstReview: number | null;
      end: number | null;
    }[];

    if (withTimes.length === 0) {
      return { rows: [], domainStart: 0, domainEnd: 1, ticks: [] as number[] };
    }

    const now = Math.max(...withTimes.map((r) => r.end ?? r.created));
    const starts = withTimes.map((r) => r.created);
    const domainStart = Math.min(...starts);
    const domainEnd = Math.max(now, ...withTimes.map((r) => r.end ?? now));
    const span = Math.max(domainEnd - domainStart, 1);

    // Sort by slowest first-review latency so the worst bottlenecks bubble up.
    const sorted = [...withTimes].sort((a, b) => {
      const al = a.pr.time_to_first_review_seconds ?? -1;
      const bl = b.pr.time_to_first_review_seconds ?? -1;
      return bl - al;
    });

    const pct = (t: number) => ((t - domainStart) / span) * 100;

    const rows = sorted.slice(0, 18).map((r) => ({
      ...r,
      leftPct: pct(r.created),
      reviewPct: r.firstReview != null ? pct(r.firstReview) : null,
      endPct: r.end != null ? pct(r.end) : pct(domainEnd),
      open: r.end == null,
    }));

    // ~5 evenly spaced date ticks.
    const ticks = Array.from({ length: 5 }, (_, i) =>
      Math.round(domainStart + (span * i) / 4)
    );

    return { rows, domainStart, domainEnd, ticks };
  }, [data]);

  if (rows.length === 0) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <GitPullRequest className="mx-auto mb-2 h-8 w-8 opacity-50" />
        <p>No pull request data available</p>
      </div>
    );
  }

  const fmtDate = (t: number) =>
    new Date(t).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });

  const slowest = rows[0];

  return (
    <div className="w-full">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-lg font-semibold">
          <Clock className="h-5 w-5 text-accent" />
          {title}
        </h3>
        {slowest.pr.time_to_first_review_seconds != null && (
          <div className="text-sm text-muted-foreground">
            Slowest first review:{" "}
            <span className="font-medium text-foreground">
              {formatDuration(slowest.pr.time_to_first_review_seconds)}
            </span>{" "}
            (#{slowest.pr.number})
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-4 rounded-full bg-amber-500/70" />
          Waiting for first review
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-4 rounded-full bg-primary/70" />
          In review → merge
        </span>
        <span className="flex items-center gap-1.5">
          <GitMerge className="h-3.5 w-3.5 text-primary" /> Merged
        </span>
        <span className="flex items-center gap-1.5">
          <XCircle className="h-3.5 w-3.5 text-muted-foreground" /> Open / closed
        </span>
      </div>

      {/* Gantt track */}
      <div className="relative">
        <div className="space-y-1.5">
          {rows.map((r, i) => {
            const waitEnd = r.reviewPct ?? r.endPct;
            const isHover = hovered === i;
            return (
              <div
                key={r.pr.number}
                className="group relative flex items-center gap-2"
                onMouseEnter={() => setHovered(i)}
                onMouseLeave={() => setHovered(null)}
              >
                <div className="w-28 shrink-0 truncate text-right text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">
                    #{r.pr.number}
                  </span>{" "}
                  @{r.pr.author}
                </div>
                <div className="relative h-6 flex-1 rounded bg-muted/30">
                  {/* waiting-for-review segment */}
                  <div
                    className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-amber-500/70"
                    style={{
                      left: `${r.leftPct}%`,
                      width: `${Math.max(waitEnd - r.leftPct, 0.5)}%`,
                    }}
                  />
                  {/* review-to-end segment */}
                  {r.reviewPct != null && (
                    <div
                      className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-primary/70"
                      style={{
                        left: `${r.reviewPct}%`,
                        width: `${Math.max(r.endPct - r.reviewPct, 0.5)}%`,
                      }}
                    />
                  )}
                  {/* end marker */}
                  <div
                    className="absolute top-1/2 -translate-y-1/2"
                    style={{ left: `calc(${r.endPct}% - 6px)` }}
                  >
                    {r.pr.merged_at ? (
                      <GitMerge className="h-3.5 w-3.5 text-primary" />
                    ) : r.open ? (
                      <GitPullRequest className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                  </div>

                  {/* Hover detail */}
                  {isHover && (
                    <div className="absolute -top-1 left-0 z-10 -translate-y-full rounded-lg border border-border bg-card p-3 text-xs shadow-xl">
                      <div className="mb-1 max-w-xs truncate font-medium">
                        #{r.pr.number} {r.pr.title}
                      </div>
                      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted-foreground">
                        <span>First review</span>
                        <span className="text-foreground">
                          {formatDuration(
                            r.pr.time_to_first_review_seconds
                          )}
                        </span>
                        <span>Time to merge</span>
                        <span className="text-foreground">
                          {formatDuration(r.pr.time_to_merge_seconds)}
                        </span>
                        <span>State</span>
                        <span className="text-foreground">{r.pr.state}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Date axis */}
        <div className="ml-30 mt-2 flex justify-between text-[10px] text-muted-foreground">
          {ticks.map((t, i) => (
            <span key={i}>{fmtDate(t)}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

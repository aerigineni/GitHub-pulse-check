"use client";

import { Flame, FileCode } from "lucide-react";
import type { HotspotRow } from "../../lib/types";

interface HotspotGraphProps {
  data: HotspotRow[];
  title?: string;
  limit?: number;
}

/**
 * Smartly shorten a long path while keeping the parts that matter:
 * keep the first segment and the last two, eliding the middle.
 *   src/components/charts/HotspotGraph.tsx → src/…/charts/HotspotGraph.tsx
 * The full path is always available via the row's `title` tooltip.
 */
function truncatePath(path: string, maxLen = 46): string {
  if (path.length <= maxLen) return path;
  const parts = path.split("/");
  if (parts.length <= 2) return "…" + path.slice(-(maxLen - 1));
  const first = parts[0];
  const tail = parts.slice(-2).join("/");
  const candidate = `${first}/…/${tail}`;
  return candidate.length <= maxLen ? candidate : "…/" + tail;
}

export function HotspotGraph({
  data,
  title = "Code Hotspots",
  limit = 15,
}: HotspotGraphProps) {
  if (!data || data.length === 0) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <FileCode className="mx-auto mb-2 h-8 w-8 opacity-50" />
        <p>No file change data available</p>
      </div>
    );
  }

  const sorted = [...data].sort((a, b) => b.changes - a.changes).slice(0, limit);
  const max = Math.max(...sorted.map((d) => d.changes), 1);

  const totals = sorted.reduce(
    (acc, d) => ({
      changes: acc.changes + d.changes,
      additions: acc.additions + d.additions,
      deletions: acc.deletions + d.deletions,
    }),
    { changes: 0, additions: 0, deletions: 0 }
  );

  return (
    <div className="w-full">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-lg font-semibold">
          <Flame className="h-5 w-5 text-orange-400" />
          {title}
        </h3>
        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          <span>Files tracked: {data.length}</span>
          <span>Top {sorted.length} shown</span>
        </div>
      </div>

      <div className="space-y-2">
        {sorted.map((row) => {
          const pct = Math.max((row.changes / max) * 100, 2);
          return (
            <div key={row.filename} className="group">
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <span
                  className="truncate font-mono text-xs text-slate-100"
                  title={row.filename}
                >
                  {truncatePath(row.filename)}
                </span>
                <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-slate-300">
                  <span className="font-semibold text-slate-100">
                    {row.changes.toLocaleString()}
                  </span>{" "}
                  changes
                  <span className="ml-2 text-emerald-400">
                    +{row.additions.toLocaleString()}
                  </span>{" "}
                  <span className="text-red-400">
                    −{row.deletions.toLocaleString()}
                  </span>
                  <span className="ml-2 text-muted-foreground">
                    {row.commits} commit{row.commits === 1 ? "" : "s"}
                  </span>
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted/40">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-orange-500/70 to-orange-400 transition-all group-hover:from-orange-500 group-hover:to-amber-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-4 text-center">
        <div className="rounded-lg bg-muted/40 p-3">
          <div className="text-2xl font-bold text-orange-400">
            {totals.changes.toLocaleString()}
          </div>
          <div className="text-xs text-muted-foreground">Total Changes</div>
        </div>
        <div className="rounded-lg bg-muted/40 p-3">
          <div className="text-2xl font-bold text-emerald-400">
            {totals.additions.toLocaleString()}
          </div>
          <div className="text-xs text-muted-foreground">Lines Added</div>
        </div>
        <div className="rounded-lg bg-muted/40 p-3">
          <div className="text-2xl font-bold text-red-400">
            {totals.deletions.toLocaleString()}
          </div>
          <div className="text-xs text-muted-foreground">Lines Deleted</div>
        </div>
      </div>
    </div>
  );
}

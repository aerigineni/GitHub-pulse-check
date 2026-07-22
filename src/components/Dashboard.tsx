"use client";

import { Filter } from "lucide-react";
import { ActivityHeatmap } from "./charts/ActivityHeatmap";
import { HotspotGraph } from "./charts/HotspotGraph";
import { ContributorsChart } from "./charts/ContributorsChart";
import { PRTimeline } from "./charts/PRTimeline";
import type { DashboardPayload, PanelKind, StatChip } from "../lib/types";
import { cn } from "../lib/utils";

const toneClass: Record<NonNullable<StatChip["tone"]>, string> = {
  default: "text-foreground",
  good: "text-emerald-400",
  warn: "text-amber-400",
  bad: "text-red-400",
};

function Chip({ chip }: { chip: StatChip }) {
  return (
    <div className="rounded-xl border border-border bg-card/60 px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">
        {chip.label}
      </div>
      <div
        className={cn(
          "mt-0.5 text-2xl font-semibold tabular-nums",
          toneClass[chip.tone ?? "default"]
        )}
      >
        {chip.value}
      </div>
      {chip.hint && (
        <div className="mt-0.5 text-[11px] text-muted-foreground">
          {chip.hint}
        </div>
      )}
    </div>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card/60 p-5 shadow-sm">
      {children}
    </div>
  );
}

export function Dashboard({ payload }: { payload: DashboardPayload }) {
  const { data, panels } = payload;
  const focus = payload.focusAuthor;
  const suffix = focus ? ` — @${focus}` : "";

  const renderPanel = (kind: PanelKind) => {
    switch (kind) {
      case "contributors":
        return <ContributorsChart data={data.contributors} />;
      case "heatmap":
        return (
          <ActivityHeatmap
            data={data.heatmap}
            title={`Commit Activity Heatmap${suffix}`}
          />
        );
      case "hotspots":
        return (
          <HotspotGraph data={data.hotspots} title={`Code Hotspots${suffix}`} />
        );
      case "bottlenecks":
        return (
          <PRTimeline
            data={data.timeline}
            title={`PR Review Bottlenecks${suffix}`}
          />
        );
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          Pulse check for{" "}
          <span className="font-mono text-foreground">{payload.repository}</span>
          {focus && (
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">
              <Filter className="h-3 w-3" />
              Filtered to @{focus}
            </span>
          )}
        </div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">
          {payload.headline}
        </h2>
      </div>

      {/* Metric chips — numbers, not prose */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {payload.chips.map((chip) => (
          <Chip key={chip.label} chip={chip} />
        ))}
      </div>

      {/* Panels selected by the query router */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {panels.map((kind) => (
          <div
            key={kind}
            className={cn(
              // Give the wide visualizations full width.
              kind === "hotspots" || kind === "bottlenecks"
                ? "xl:col-span-2"
                : ""
            )}
          >
            <Panel>{renderPanel(kind)}</Panel>
          </div>
        ))}
      </div>
    </div>
  );
}

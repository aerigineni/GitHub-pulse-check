"use client";

import { useMemo, useState } from "react";
import { CalendarClock } from "lucide-react";
import type { HeatmapPoint } from "../../lib/types";

interface ActivityHeatmapProps {
  data: HeatmapPoint[];
  title?: string;
}

// ClickHouse toDayOfWeek: 1 = Monday … 7 = Sunday.
const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

/**
 * A true GitHub-style 2D activity matrix: day-of-week (rows) × hour-of-day
 * (columns), with color-density squares from dark slate (no commits) to bright
 * blue (peak volume).
 */
export function ActivityHeatmap({
  data,
  title = "Commit Activity Heatmap",
}: ActivityHeatmapProps) {
  const [hover, setHover] = useState<{
    day: number;
    hour: number;
    count: number;
  } | null>(null);

  const { grid, max, total, peak } = useMemo(() => {
    const grid = new Map<string, number>();
    let max = 0;
    let total = 0;
    let peak: { day: number; hour: number; count: number } | null = null;

    for (const p of data) {
      grid.set(`${p.day}:${p.hour}`, p.count);
      total += p.count;
      if (p.count > max) max = p.count;
      if (!peak || p.count > peak.count)
        peak = { day: p.day, hour: p.hour, count: p.count };
    }
    return { grid, max: max || 1, total, peak };
  }, [data]);

  if (!data || data.length === 0) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <CalendarClock className="mx-auto mb-2 h-8 w-8 opacity-50" />
        <p>No commit activity data available</p>
      </div>
    );
  }

  // Map a count to a background color: dark slate → bright blue.
  const cellColor = (count: number): string => {
    if (count === 0) return "hsl(217 33% 16%)";
    const t = count / max; // 0..1
    // Lightness rises and alpha rises with intensity for a "brightening" feel.
    const alpha = 0.35 + t * 0.65;
    return `hsl(217 91% ${45 + t * 15}% / ${alpha})`;
  };

  const peakLabel =
    peak && peak.count > 0
      ? `${DAY_LABELS[peak.day - 1]} ${String(peak.hour).padStart(2, "0")}:00`
      : "—";

  return (
    <div className="w-full">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-lg font-semibold">
          <CalendarClock className="h-5 w-5 text-primary" />
          {title}
        </h3>
        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          <span>
            Peak:{" "}
            <span className="font-medium text-foreground">{peakLabel}</span>
          </span>
          <span>{total.toLocaleString()} commits</span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[560px]">
          {/* Hour axis */}
          <div
            className="grid items-center pb-1"
            style={{
              gridTemplateColumns: `32px repeat(24, minmax(0, 1fr))`,
            }}
          >
            <div />
            {HOURS.map((h) => (
              <div
                key={h}
                className="text-center text-[9px] tabular-nums text-muted-foreground"
              >
                {h % 3 === 0 ? String(h).padStart(2, "0") : ""}
              </div>
            ))}
          </div>

          {/* Day rows */}
          {DAY_LABELS.map((label, di) => {
            const day = di + 1;
            return (
              <div
                key={label}
                className="grid items-center gap-[3px] py-[1.5px]"
                style={{
                  gridTemplateColumns: `32px repeat(24, minmax(0, 1fr))`,
                }}
              >
                <div className="pr-1 text-right text-[10px] font-medium text-muted-foreground">
                  {label}
                </div>
                {HOURS.map((h) => {
                  const count = grid.get(`${day}:${h}`) ?? 0;
                  return (
                    <div
                      key={h}
                      className="aspect-square w-full rounded-[3px] ring-1 ring-inset ring-white/5 transition-transform hover:scale-125 hover:ring-white/40"
                      style={{ backgroundColor: cellColor(count) }}
                      onMouseEnter={() => setHover({ day, hour: h, count })}
                      onMouseLeave={() => setHover(null)}
                      title={`${label} ${String(h).padStart(2, "0")}:00 — ${count} commit${count === 1 ? "" : "s"}`}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend + live hover readout */}
      <div className="mt-4 flex items-center justify-between">
        <div className="h-5 text-xs text-muted-foreground">
          {hover && (
            <span>
              <span className="font-medium text-foreground">
                {DAY_LABELS[hover.day - 1]}{" "}
                {String(hover.hour).padStart(2, "0")}:00
              </span>{" "}
              · {hover.count} commit{hover.count === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <span>Less</span>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <span
              key={t}
              className="h-3 w-3 rounded-[3px] ring-1 ring-inset ring-white/5"
              style={{ backgroundColor: cellColor(Math.round(t * max)) }}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
}

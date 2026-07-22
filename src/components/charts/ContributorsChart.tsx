"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { Trophy, GitCommitHorizontal } from "lucide-react";
import type { ContributorRow } from "../../lib/types";

interface Props {
  data: ContributorRow[];
  title?: string;
}

export function ContributorsChart({
  data,
  title = "Who Carried the Team",
}: Props) {
  if (!data || data.length === 0) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <Trophy className="mx-auto mb-2 h-8 w-8 opacity-50" />
        <p>No contributor data available</p>
      </div>
    );
  }

  const sorted = [...data].sort((a, b) => b.commits - a.commits).slice(0, 10);
  const max = Math.max(...sorted.map((d) => d.commits), 1);
  const leader = sorted[0];

  return (
    <div className="w-full">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-lg font-semibold">
          <Trophy className="h-5 w-5 text-amber-400" />
          {title}
        </h3>
        <div className="text-sm text-muted-foreground">
          Leader:{" "}
          <span className="font-medium text-foreground">@{leader.author}</span>
        </div>
      </div>

      <div className="h-[360px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={sorted}
            layout="vertical"
            margin={{ left: 10, right: 40, top: 5, bottom: 5 }}
          >
            <CartesianGrid strokeDasharray="3 3" opacity={0.25} horizontal={false} />
            <XAxis
              type="number"
              tick={{ fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="author"
              width={110}
              tick={{ fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v: string) => `@${v}`}
            />
            <Tooltip
              cursor={{ fill: "hsl(var(--muted) / 0.3)" }}
              formatter={(value: number, name: string) => {
                const labels: Record<string, string> = {
                  commits: "Commits",
                  additions: "Lines added",
                  deletions: "Lines deleted",
                };
                return [value.toLocaleString(), labels[name] || name];
              }}
              labelFormatter={(l: string) => `@${l}`}
              contentStyle={{
                backgroundColor: "hsl(var(--card))",
                border: "1px solid hsl(var(--border))",
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            <Bar dataKey="commits" radius={[0, 4, 4, 0]} maxBarSize={26}>
              {sorted.map((entry, i) => (
                <Cell
                  key={i}
                  fill={`hsl(var(--primary) / ${0.4 + (entry.commits / max) * 0.6})`}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {sorted.slice(0, 3).map((c, i) => (
          <div
            key={c.author}
            className="rounded-lg border border-border bg-muted/40 p-3"
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className="text-amber-400">#{i + 1}</span>@{c.author}
            </div>
            <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <GitCommitHorizontal className="h-3.5 w-3.5" />
              {c.commits.toLocaleString()} commits
              <span className="text-green-500">+{c.additions.toLocaleString()}</span>
              <span className="text-red-500">-{c.deletions.toLocaleString()}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

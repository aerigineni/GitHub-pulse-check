# GitHub "Pulse Check" Agent

Ask any public GitHub repo a question in plain English and get back an
**interactive dashboard**, never a wall of text. Built for the ClickHouse &
Trigger.dev Virtual Summer Hackathon 2026.

> Theme: _"Beyond the Wall of Text."_ The chat response **is** the product —
> heatmaps, hotspot bars, contributor leaderboards, and a PR-review Gantt.

## Stack

| Layer          | Tech                                             |
| -------------- | ------------------------------------------------ |
| Frontend       | Next.js 15 (App Router), React 19, Tailwind v4   |
| Charts         | Recharts + custom Gantt, Lucide icons            |
| Background jobs| Trigger.dev v4 (`github-repo-sync` task)         |
| Analytics DB   | ClickHouse Cloud (OLAP)                          |
| Source data    | GitHub REST API (Octokit)                        |

## Architecture

```
User question ─▶ runAnalysis() server action
                   │
                   ├─ routeQuery()   semantic router → which panels
                   ├─ repoHasData()  ClickHouse check
                   │      └─ if empty → startRepositorySync() → Trigger.dev task
                   │                          └─ ingestRepository() → ClickHouse
                   └─ getDashboardData()  parallel ClickHouse analytics queries
                          └─ DashboardPayload → <Dashboard/> renders charts
```

- **`src/lib/ingest.ts`** — framework-agnostic GitHub → ClickHouse pipeline
  (commits, per-commit file changes, PRs, PR reviews) with bounded pagination.
- **`src/trigger/githubSync.ts`** — thin Trigger.dev wrapper around `ingest`.
- **`src/lib/analytics.ts`** — parameterized ClickHouse queries. NOTE: ClickHouse
  Cloud uses SharedReplacingMergeTree which does **not** support `FINAL`, so we
  dedup in-query with `GROUP BY` + `any()` / `argMax(col, _inserted_at)`.
- **`src/lib/router.ts`** — deterministic keyword router (no external LLM key
  required); swap in an LLM by returning the same `{ panels, headline }` shape.
- **`src/components/charts/`** — ActivityHeatmap, HotspotGraph, ContributorsChart,
  PRTimeline (Gantt).

## Setup

1. **Environment.** Copy the template and fill in real values:

   ```bash
   cp .env.local.example .env.local   # then edit
   ```

   Required vars: `CLICKHOUSE_HOST`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`,
   `GITHUB_ACCESS_TOKEN`, `TRIGGER_SECRET_KEY`.

   > ⚠️ **Env precedence gotcha:** Next.js loads `.env.local` with *higher*
   > priority than `.env`. Don't leave placeholder values in `.env.local` or
   > they'll shadow real values in `.env`. Put real secrets in `.env.local`
   > (git-ignored) or `.env`.

2. **Create the ClickHouse schema:**

   ```bash
   npm run db:setup
   ```

3. **Run the app + background worker (two terminals):**

   ```bash
   npm run dev          # Next.js on http://localhost:3000
   npm run trigger:dev  # Trigger.dev local worker (npx trigger.dev dev)
   ```

## Using it

1. Enter a repo (`owner/name`) in the header — default is `facebook/react`.
2. Ask something, e.g. _"Who carried the team this week and where are our
   bottlenecks?"_
3. If the repo has no data yet, the agent offers a one-click **Sync** that runs
   the Trigger.dev job, polls `/api/status?repo=…`, and auto-renders the
   dashboard when data lands.

## Scripts

| Command                 | What it does                                  |
| ----------------------- | --------------------------------------------- |
| `npm run dev`           | Next.js dev server                            |
| `npm run build`         | Production build (type-checked)               |
| `npm run db:setup`      | Create ClickHouse tables                      |
| `npm run trigger:dev`   | Trigger.dev local worker                      |
| `npm run trigger:deploy`| Deploy the Trigger.dev task                   |

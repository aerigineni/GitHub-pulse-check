"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import {
  Activity,
  Send,
  FolderGit2,
  Loader2,
  RefreshCw,
  AlertTriangle,
  Database,
  Sparkles,
  Lock,
  Star,
  Home as HomeIcon,
  ChevronDown,
  ArrowRight,
  LogIn,
  LogOut,
  UserRound,
} from "lucide-react";
import {
  runAnalysis,
  startRepositorySync,
  listMyRepos,
  getAuthStatus,
  disconnectGitHub,
} from "./actions";
import type { RepoItem, AuthStatus } from "./actions";
import { Dashboard } from "../components/Dashboard";
import type { DashboardPayload } from "../lib/types";

type Message =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "assistant"; status: "loading" }
  | { id: number; role: "assistant"; status: "dashboard"; payload: DashboardPayload }
  | { id: number; role: "assistant"; status: "error"; text: string }
  | {
      id: number;
      role: "assistant";
      status: "needsSync";
      repository: string;
      query: string;
      syncing?: boolean;
      note?: string;
    };

const SAMPLE_QUESTIONS = [
  "Who carried the team this week?",
  "Where are our review bottlenecks?",
  "Which files are the biggest hotspots?",
  "When does the team commit most?",
  "Give me a full pulse check",
];

const SAMPLE_REPOS = ["facebook/react", "vercel/next.js", "clickhouse/clickhouse"];

let messageId = 0;
const nextId = () => ++messageId;

export default function Home() {
  const [repo, setRepo] = useState("facebook/react");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Connected GitHub account + its repositories.
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [myRepos, setMyRepos] = useState<RepoItem[]>([]);
  const [myLogin, setMyLogin] = useState<string | null>(null);
  const [reposLoading, setReposLoading] = useState(true);
  const [reposError, setReposError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const loadAccount = useCallback(async () => {
    setReposLoading(true);
    try {
      const [status, reposRes] = await Promise.all([
        getAuthStatus(),
        listMyRepos(),
      ]);
      setAuth(status);
      setMyRepos(reposRes.repos);
      setMyLogin(reposRes.login ?? status.login ?? null);
      setReposError(reposRes.error ?? null);
    } catch {
      setReposError("Failed to load your account.");
    } finally {
      setReposLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAccount();
    // Surface the OAuth redirect result, then clean the URL.
    const params = new URLSearchParams(window.location.search);
    const a = params.get("auth");
    if (a === "error")
      setAuthNotice("GitHub connection failed. Please try again.");
    else if (a === "unconfigured")
      setAuthNotice(
        "GitHub OAuth isn't configured on this deployment (set GITHUB_OAUTH_CLIENT_ID / _SECRET)."
      );
    if (a) window.history.replaceState({}, "", "/");
  }, [loadAccount]);

  async function disconnect() {
    await disconnectGitHub();
    setMyRepos([]);
    setMyLogin(null);
    setMessages([]);
    await loadAccount();
  }

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  const update = (id: number, patch: Partial<Message>) =>
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? ({ ...m, ...patch } as Message) : m))
    );

  // Return to the selection screen without a page refresh (keeps loaded repos).
  const goHome = () => setMessages([]);

  // Switch repo. Changing to a different repo starts a fresh conversation for
  // that repo; app state (repo list, account) is preserved.
  const switchRepo = (next: string) => {
    if (next !== repo) setMessages([]);
    setRepo(next);
  };

  async function ask(question: string) {
    const q = question.trim();
    if (!q || !repo.trim() || busy) return;
    setBusy(true);
    setInput("");

    setMessages((prev) => [
      ...prev,
      { id: nextId(), role: "user", text: q },
    ]);
    const loadingId = nextId();
    setMessages((prev) => [
      ...prev,
      { id: loadingId, role: "assistant", status: "loading" },
    ]);

    try {
      const res = await runAnalysis(repo, q);
      if (res.success && res.payload) {
        update(loadingId, { status: "dashboard", payload: res.payload });
      } else if (res.needsSync) {
        update(loadingId, {
          status: "needsSync",
          repository: repo,
          query: q,
        });
      } else {
        update(loadingId, {
          status: "error",
          text: res.error ?? "Something went wrong.",
        });
      }
    } catch {
      update(loadingId, {
        status: "error",
        text: "Unexpected error running the analysis.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function doSync(id: number, repository: string, query: string) {
    update(id, { syncing: true, note: "Starting background sync…" });
    const res = await startRepositorySync(repository);
    if (!res.success) {
      update(id, { status: "error", text: res.error ?? "Sync failed." });
      return;
    }

    // Poll the status route until ClickHouse has data, then auto-run the query.
    update(id, {
      note: "Syncing commits, PRs & reviews into ClickHouse… (this can take a minute)",
    });
    const started = Date.now();
    const poll = async (): Promise<boolean> => {
      try {
        const r = await fetch(
          `/api/status?repo=${encodeURIComponent(repository)}`,
          { cache: "no-store" }
        );
        const j = await r.json();
        return Boolean(j.ready);
      } catch {
        return false;
      }
    };

    while (Date.now() - started < 5 * 60 * 1000) {
      await new Promise((r) => setTimeout(r, 4000));
      if (await poll()) {
        update(id, { status: "loading" });
        const res2 = await runAnalysis(repository, query);
        if (res2.success && res2.payload) {
          update(id, { status: "dashboard", payload: res2.payload });
        } else {
          update(id, {
            status: "error",
            text: res2.error ?? "Data synced but analysis failed.",
          });
        }
        return;
      }
    }
    update(id, {
      status: "error",
      text: "Sync is taking longer than expected. Ensure `npx trigger.dev dev` is running, then ask again.",
    });
  }

  return (
    <div className="flex h-screen flex-col bg-background">
      {/* Header */}
      <header className="border-b border-border bg-card/40 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <button
            onClick={goHome}
            className="flex items-center gap-3 text-left transition hover:opacity-80"
            title="Back to repository selection"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold leading-tight">
                GitHub Pulse Check
              </h1>
              <p className="text-xs text-muted-foreground">
                Next.js · Trigger.dev · ClickHouse
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2">
            {auth?.connected ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm">
                <UserRound className="h-4 w-4 text-emerald-400" />
                <span className="max-w-[8rem] truncate">
                  @{auth.login ?? myLogin ?? "connected"}
                </span>
                <button
                  onClick={disconnect}
                  title="Disconnect GitHub"
                  className="ml-1 text-muted-foreground transition hover:text-foreground"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <a
                href="/api/auth/login"
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90"
                title="Connect your GitHub account"
              >
                <LogIn className="h-4 w-4" />
                <span className="hidden sm:inline">Connect GitHub</span>
              </a>
            )}
            {messages.length > 0 && (
              <button
                onClick={goHome}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground"
                title="Change repository / home"
              >
                <HomeIcon className="h-4 w-4" />
                <span className="hidden sm:inline">Home</span>
              </button>
            )}
            <RepoSwitcher
              repo={repo}
              myRepos={myRepos}
              onSelect={switchRepo}
            />
          </div>
        </div>
      </header>

      {/* Conversation */}
      <main ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-4 py-6">
          {authNotice && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{authNotice}</span>
              <button
                onClick={() => setAuthNotice(null)}
                className="text-amber-300/70 hover:text-amber-200"
              >
                Dismiss
              </button>
            </div>
          )}
          {messages.length === 0 ? (
            <EmptyState
              repo={repo}
              onPickRepo={setRepo}
              onAsk={ask}
              myRepos={myRepos}
              myLogin={myLogin}
              reposLoading={reposLoading}
              reposError={reposError}
              connected={Boolean(auth?.connected)}
            />
          ) : (
            <div className="space-y-6">
              {messages.map((m) => (
                <MessageView key={m.id} m={m} onSync={doSync} />
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Composer */}
      <footer className="border-t border-border bg-card/40 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="flex items-center gap-2 rounded-2xl border border-border bg-background px-3 py-2"
          >
            <Sparkles className="h-5 w-5 text-muted-foreground" />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Ask about ${repo || "a repo"}…`}
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Ask
            </button>
          </form>
        </div>
      </footer>
    </div>
  );
}

function RepoSwitcher({
  repo,
  myRepos,
  onSelect,
}: {
  repo: string;
  myRepos: RepoItem[];
  onSelect: (r: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const commit = (value: string) => {
    const v = value.trim();
    if (!v) return;
    onSelect(v);
    setDraft("");
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm transition hover:bg-muted"
        title="Switch repository"
      >
        <FolderGit2 className="h-4 w-4 text-muted-foreground" />
        <span className="max-w-[10rem] truncate font-mono text-xs sm:max-w-[14rem]">
          {repo || "Select a repo"}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-muted-foreground transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <>
          {/* Click-away backdrop */}
          <div
            className="fixed inset-0 z-30"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 z-40 mt-2 w-80 rounded-xl border border-border bg-card p-2 shadow-2xl">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commit(draft);
              }}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1.5"
            >
              <FolderGit2 className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="owner/repo"
                spellCheck={false}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                className="inline-flex items-center rounded-md bg-primary p-1 text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
                title="Go"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {myRepos.length > 0 && (
              <>
                <div className="px-2 pb-1 pt-2 text-[10px] uppercase tracking-wide text-muted-foreground">
                  Your repositories
                </div>
                <div className="max-h-64 space-y-0.5 overflow-y-auto">
                  {myRepos.map((r) => {
                    const active = r.full_name === repo;
                    return (
                      <button
                        key={r.full_name}
                        onClick={() => commit(r.full_name)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                          active ? "bg-primary/15" : "hover:bg-muted"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          {r.private ? (
                            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                          ) : (
                            <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          )}
                          <span className="truncate font-mono text-xs">
                            {r.full_name}
                          </span>
                        </span>
                        {r.stars > 0 && (
                          <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground">
                            <Star className="h-3 w-3" />
                            {r.stars}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function EmptyState({
  repo,
  onPickRepo,
  onAsk,
  myRepos,
  myLogin,
  reposLoading,
  reposError,
  connected,
}: {
  repo: string;
  onPickRepo: (r: string) => void;
  onAsk: (q: string) => void;
  myRepos: RepoItem[];
  myLogin: string | null;
  reposLoading: boolean;
  reposError: string | null;
  connected: boolean;
}) {
  return (
    <div className="mx-auto max-w-3xl pt-10 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary">
        <Activity className="h-7 w-7" />
      </div>
      <h2 className="text-2xl font-semibold tracking-tight">
        Ask a repo anything. Get a dashboard back.
      </h2>
      <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
        Pick one of your repositories (or type any public one), then ask in plain
        English. The answer is never a wall of text — it&apos;s an interactive
        dashboard built live from ClickHouse.
      </p>

      {/* The signed-in account's real repositories */}
      <div className="mx-auto mt-6 max-w-2xl rounded-2xl border border-border bg-card/60 p-4 text-left">
        <div className="mb-3 flex items-center gap-2 text-sm font-medium">
          <FolderGit2 className="h-4 w-4 text-primary" />
          {myLogin ? (
            <>
              Your repositories{" "}
              <span className="text-muted-foreground">@{myLogin}</span>
            </>
          ) : (
            "Your repositories"
          )}
        </div>

        {reposLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : !connected ? (
          <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
            <span>
              Connect your GitHub account to browse and analyze your own
              repositories (public &amp; private).
            </span>
            <a
              href="/api/auth/login"
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90"
            >
              <LogIn className="h-4 w-4" />
              Connect GitHub
            </a>
          </div>
        ) : reposError ? (
          <div className="flex items-start gap-2 text-sm text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {reposError}
          </div>
        ) : myRepos.length === 0 ? (
          <div className="text-sm text-muted-foreground">
            No repositories found for this account.
          </div>
        ) : (
          <div className="grid max-h-64 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {myRepos.map((r) => {
              const active = repo === r.full_name;
              return (
                <button
                  key={r.full_name}
                  onClick={() => onPickRepo(r.full_name)}
                  title={r.description ?? undefined}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition ${
                    active
                      ? "border-primary bg-primary/15"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {r.private ? (
                      <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate font-mono text-xs">
                      {r.full_name}
                    </span>
                  </span>
                  {r.stars > 0 && (
                    <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground">
                      <Star className="h-3 w-3" />
                      {r.stars}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Popular public repos as quick picks */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-sm">
        <span className="text-muted-foreground">Or try:</span>
        {SAMPLE_REPOS.map((r) => (
          <button
            key={r}
            onClick={() => onPickRepo(r)}
            className={`rounded-full border px-3 py-1 font-mono text-xs transition ${
              repo === r
                ? "border-primary bg-primary/15 text-primary"
                : "border-border hover:bg-muted"
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="mt-6 grid gap-2 sm:grid-cols-2">
        {SAMPLE_QUESTIONS.map((q) => (
          <button
            key={q}
            onClick={() => onAsk(q)}
            className="rounded-xl border border-border bg-card/60 px-4 py-3 text-left text-sm transition hover:border-primary/50 hover:bg-muted"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageView({
  m,
  onSync,
}: {
  m: Message;
  onSync: (id: number, repo: string, query: string) => void;
}) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm text-primary-foreground">
          {m.text}
        </div>
      </div>
    );
  }

  if (m.status === "loading") {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        Running ClickHouse analytics…
      </div>
    );
  }

  if (m.status === "error") {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
        <div className="text-red-200">{m.text}</div>
      </div>
    );
  }

  if (m.status === "needsSync") {
    return (
      <div className="rounded-2xl border border-border bg-card/60 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <Database className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold">
              No data for{" "}
              <span className="font-mono text-sm">{m.repository}</span> yet
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              I&apos;ll trigger a background sync via Trigger.dev to pull commits,
              PRs, reviews and file changes into ClickHouse, then answer your
              question automatically.
            </p>
            {m.note && (
              <p className="mt-2 flex items-center gap-2 text-sm text-primary">
                {m.syncing && <Loader2 className="h-4 w-4 animate-spin" />}
                {m.note}
              </p>
            )}
            {!m.syncing && (
              <button
                onClick={() => onSync(m.id, m.repository, m.query)}
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90"
              >
                <RefreshCw className="h-4 w-4" />
                Sync {m.repository}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // dashboard
  return <Dashboard payload={m.payload} />;
}

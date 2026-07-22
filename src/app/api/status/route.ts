import { NextResponse } from "next/server";
import { repoHasData } from "../../../lib/analytics";

// Lightweight polling endpoint the client hits after starting a sync, to know
// when ClickHouse has data to visualize. e.g. GET /api/status?repo=facebook/react
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const repo = searchParams.get("repo");

  if (!repo || !repo.includes("/")) {
    return NextResponse.json(
      { ready: false, error: "Pass ?repo=owner/name" },
      { status: 400 }
    );
  }

  try {
    const ready = await repoHasData(repo);
    return NextResponse.json({ repository: repo, ready });
  } catch (error) {
    console.error("Status check failed:", error);
    return NextResponse.json(
      { ready: false, error: "ClickHouse query failed" },
      { status: 500 }
    );
  }
}

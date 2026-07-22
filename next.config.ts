import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The ClickHouse client and Octokit are server-only; keep them out of the client bundle.
  serverExternalPackages: ["@clickhouse/client", "@octokit/rest"],
};

export default nextConfig;

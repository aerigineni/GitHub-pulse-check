import { createClient, type ClickHouseClient } from "@clickhouse/client";

/**
 * Lazily-instantiated ClickHouse client.
 *
 * We must NOT build the client at module-import time: Next.js evaluates route
 * modules during `next build` (page-data collection), and constructing the
 * client eagerly would throw if env vars aren't present at build time. Instead
 * we create it on first actual use, and cache it on globalThis so dev
 * hot-reloads don't leak sockets.
 */
const globalForClickhouse = globalThis as unknown as {
  clickhouse?: ClickHouseClient;
};

function buildClient(): ClickHouseClient {
  const url = process.env.CLICKHOUSE_HOST;
  if (!url) {
    throw new Error(
      "CLICKHOUSE_HOST is not set. Add it to .env.local (see .env.local.example)."
    );
  }

  return createClient({
    url,
    username: process.env.CLICKHOUSE_USER ?? "default",
    password: process.env.CLICKHOUSE_PASSWORD ?? "",
    database: process.env.CLICKHOUSE_DATABASE ?? "default",
    request_timeout: 30_000,
    clickhouse_settings: {
      // Batch small inserts server-side so the sync worker can fire many
      // small writes without hammering the merge tree.
      async_insert: 1,
      wait_for_async_insert: 1,
    },
  });
}

function getClient(): ClickHouseClient {
  if (!globalForClickhouse.clickhouse) {
    globalForClickhouse.clickhouse = buildClient();
  }
  return globalForClickhouse.clickhouse;
}

/**
 * A transparent proxy that instantiates the real client on first property
 * access. Call sites use it exactly like a ClickHouseClient
 * (`clickhouseClient.query(...)`, `.insert(...)`, `.exec(...)`).
 */
export const clickhouseClient: ClickHouseClient = new Proxy(
  {} as ClickHouseClient,
  {
    get(_target, prop, receiver) {
      const client = getClient();
      const value = Reflect.get(
        client as unknown as object,
        prop,
        receiver
      );
      return typeof value === "function"
        ? value.bind(client)
        : value;
    },
  }
);

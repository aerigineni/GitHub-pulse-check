import { task, logger, metadata } from "@trigger.dev/sdk/v3";
import { ingestRepository, type IngestOptions } from "../lib/ingest";

/**
 * Trigger.dev background task: syncs a GitHub repo into ClickHouse.
 *
 * The heavy lifting lives in `ingestRepository` (src/lib/ingest.ts) so it can
 * be tested outside the Trigger runtime. This wrapper just wires up logging,
 * progress metadata, retries, and duration limits.
 */
export const githubSyncTask = task({
  id: "github-repo-sync",
  maxDuration: 1800, // a single repo sync can involve hundreds of API calls
  run: async (payload: IngestOptions) => {
    logger.info(`Starting Pulse Check sync for ${payload.owner}/${payload.repo}`);
    metadata.set("repository", `${payload.owner}/${payload.repo}`);
    metadata.set("stage", "ingesting");

    const counts = await ingestRepository(payload, (msg) => {
      logger.info(msg);
      metadata.set("lastLog", msg);
    });

    metadata.set("stage", "done");
    metadata.set("counts", counts as unknown as Record<string, number>);

    return {
      success: true,
      repository: `${payload.owner}/${payload.repo}`,
      counts,
      message: `Synced ${payload.owner}/${payload.repo} into ClickHouse.`,
    };
  },
});

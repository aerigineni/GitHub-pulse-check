// Load .env / .env.local before the client module reads process.env.
// (ESM evaluates imports in source order, so this must come first.)
import 'dotenv/config';
import { clickhouseClient } from './clickhouse';

export async function createTables() {
  // Table for GitHub commits
  await clickhouseClient.exec({
    query: `
      CREATE TABLE IF NOT EXISTS github_commits (
        commit_sha String,
        author_username String,
        commit_message String,
        committed_at DateTime,
        repository String,
        _inserted_at DateTime DEFAULT now()
      ) ENGINE = ReplacingMergeTree(_inserted_at)
      ORDER BY (repository, committed_at, commit_sha)
      PARTITION BY toYYYYMM(committed_at)
    `,
  });

  // Table for GitHub pull requests
  await clickhouseClient.exec({
    query: `
      CREATE TABLE IF NOT EXISTS github_pull_requests (
        pr_id UInt64,
        number UInt32,
        author_username String,
        title String,
        state String,
        created_at DateTime,
        closed_at Nullable(DateTime),
        merged_at Nullable(DateTime),
        time_to_merge_seconds Nullable(UInt32),
        repository String,
        _inserted_at DateTime DEFAULT now()
      ) ENGINE = ReplacingMergeTree(_inserted_at)
      ORDER BY (repository, created_at, pr_id)
      PARTITION BY toYYYYMM(created_at)
    `,
  });

  // Table for PR reviews (for bottleneck analysis)
  await clickhouseClient.exec({
    query: `
      CREATE TABLE IF NOT EXISTS github_pr_reviews (
        review_id UInt64,
        pr_number UInt32,
        reviewer_username String,
        state String,
        submitted_at DateTime,
        repository String,
        _inserted_at DateTime DEFAULT now()
      ) ENGINE = ReplacingMergeTree(_inserted_at)
      ORDER BY (repository, pr_number, submitted_at, review_id)
      PARTITION BY toYYYYMM(submitted_at)
    `,
  });

  // Table for file changes in commits (for hotspot analysis)
  await clickhouseClient.exec({
    query: `
      CREATE TABLE IF NOT EXISTS github_file_changes (
        commit_sha String,
        filename String,
        status String,
        additions UInt32,
        deletions UInt32,
        changes UInt32,
        repository String,
        committed_at DateTime,
        _inserted_at DateTime DEFAULT now()
      ) ENGINE = MergeTree()
      ORDER BY (repository, committed_at, filename)
      PARTITION BY toYYYYMM(committed_at)
    `,
  });

  console.log('All ClickHouse tables created successfully!');
}

// Run directly with `npm run db:setup`. ESM-safe "is this the entrypoint?" check.
import { pathToFileURL } from 'node:url';

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  createTables()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Failed to create tables:', err);
      process.exit(1);
    });
}
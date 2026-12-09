import type { PuzzleMetadata, Cohort } from '../shared/types.ts';
import type { ValidatedScore } from './domain.ts';

export interface AttemptRow {
  id: string;
  player_id: string;
  puzzle_id: string;
  started_at: Date;
  completed_at: Date | null;
  moves: number | null;
  seconds: number | null;
  hints: number | null;
  submission_hash: string | null;
}

export interface StoredAttempt extends AttemptRow {
  definition: PuzzleMetadata;
}

export interface ScoreRow {
  moves: number;
  seconds: number;
  count: number;
}

import { SQL } from 'bun';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export function connectDatabase(env = process.env) {
  return new SQL({
    hostname: env.PGHOST || 'localhost',
    port: Number(env.PGPORT || 5432),
    database: env.PGDATABASE || 'pipes',
    username: env.PGUSER || 'pipes',
    password: env.PGPASSWORD,
    max: 5,
    idleTimeout: 30,
    connectionTimeout: 10,
  });
}

export async function migrate(sql: SQL) {
  const directory = new URL('./migrations/', import.meta.url);

  const files = (await readdir(directory)).filter((f) => /^\d+.*\.sql$/.test(f)).sort();
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(77124391)`;
    await tx`CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
    for (const file of files) {
      const done = await tx<
        { version: string }[]
      >`SELECT version FROM schema_migrations WHERE version=${file}`;
      if (done.length) continue;
      await tx.file(fileURLToPath(new URL(file, directory)));
      await tx`INSERT INTO schema_migrations (version) VALUES (${file})`;
    }
  });
}

export function repository(sql: SQL) {
  return {
    ready: async () => {
      await sql`SELECT 1`;
    },
    ensurePuzzle: async (puzzle: PuzzleMetadata) => {
      await sql`INSERT INTO puzzles (id,puzzle_date,revision,definition) VALUES (${puzzle.id},${puzzle.date}::date,${puzzle.revision},${JSON.stringify(puzzle)}::text::jsonb) ON CONFLICT (id) DO NOTHING`;
    },
    puzzle: async (id: string): Promise<PuzzleMetadata | undefined> =>
      (
        await sql<{ definition: PuzzleMetadata }[]>`SELECT definition FROM puzzles WHERE id=${id}`
      )[0]?.definition,
    start: async (player: string, puzzle: string) => {
      const rows = await sql<
        AttemptRow[]
      >`INSERT INTO attempts (id,player_id,puzzle_id) VALUES (${crypto.randomUUID()}::uuid,${player}::uuid,${puzzle}) ON CONFLICT (player_id,puzzle_id) DO NOTHING RETURNING *`;
      return {
        created: !!rows.length,
        attempt:
          rows[0] ||
          (
            await sql<
              AttemptRow[]
            >`SELECT * FROM attempts WHERE player_id=${player}::uuid AND puzzle_id=${puzzle}`
          )[0],
      };
    },
    attempt: async (id: string, player: string): Promise<StoredAttempt | undefined> =>
      (
        await sql<
          StoredAttempt[]
        >`SELECT a.*,p.definition FROM attempts a JOIN puzzles p ON p.id=a.puzzle_id WHERE a.id=${id}::uuid AND a.player_id=${player}::uuid`
      )[0],
    finish: async (id: string, player: string, score: ValidatedScore) => {
      const rows = await sql<
        AttemptRow[]
      >`UPDATE attempts SET completed_at=now(),moves=${score.moves},seconds=${score.seconds},hints=${score.hints},submission_hash=${score.hash} WHERE id=${id}::uuid AND player_id=${player}::uuid AND completed_at IS NULL AND EXISTS (
    SELECT 1 FROM puzzles p WHERE p.id=attempts.puzzle_id
      AND clock_timestamp() >= (p.puzzle_date::timestamp AT TIME ZONE 'UTC') - interval '14 hours'
      AND clock_timestamp() < (p.puzzle_date::timestamp AT TIME ZONE 'UTC') + interval '36 hours'
  ) RETURNING *`;
      return {
        accepted: !!rows.length,
        attempt:
          rows[0] ||
          (
            await sql<
              AttemptRow[]
            >`SELECT * FROM attempts WHERE id=${id}::uuid AND player_id=${player}::uuid`
          )[0],
      };
    },
    score: async (puzzle: string, player: string): Promise<StoredAttempt | undefined> =>
      (
        await sql<
          StoredAttempt[]
        >`SELECT a.*,p.definition FROM attempts a JOIN puzzles p ON p.id=a.puzzle_id WHERE a.puzzle_id=${puzzle} AND a.player_id=${player}::uuid AND a.completed_at IS NOT NULL`
      )[0],
    distribution: async (puzzle: string, cohort: Cohort) =>
      cohort === 'all'
        ? sql<
            ScoreRow[]
          >`SELECT moves,seconds,count(*)::integer AS count FROM attempts WHERE puzzle_id=${puzzle} AND completed_at IS NOT NULL GROUP BY moves,seconds`
        : sql<
            ScoreRow[]
          >`SELECT moves,seconds,count(*)::integer AS count FROM attempts WHERE puzzle_id=${puzzle} AND completed_at IS NOT NULL AND (hints=0)=${cohort === 'unassisted'} GROUP BY moves,seconds`,
  };
}

export type Repository = ReturnType<typeof repository>;

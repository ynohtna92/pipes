CREATE TABLE puzzles (
  id text PRIMARY KEY,
  puzzle_date date NOT NULL,
  revision text NOT NULL,
  definition jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE attempts (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL,
  puzzle_id text NOT NULL REFERENCES puzzles(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  moves integer CHECK (moves BETWEEN 1 AND 10000),
  seconds integer CHECK (seconds BETWEEN 0 AND 86400),
  hints integer CHECK (hints BETWEEN 0 AND 1000),
  submission_hash text,
  UNIQUE (player_id, puzzle_id),
  CHECK ((completed_at IS NULL AND moves IS NULL AND seconds IS NULL AND hints IS NULL AND submission_hash IS NULL)
      OR (completed_at IS NOT NULL AND moves IS NOT NULL AND seconds IS NOT NULL AND hints IS NOT NULL AND submission_hash IS NOT NULL))
);
CREATE INDEX attempts_distribution ON attempts (puzzle_id) INCLUDE (moves, seconds, hints) WHERE completed_at IS NOT NULL;

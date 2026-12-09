-- The API also validates these rules; keep storage safe if another writer is added.
ALTER TABLE attempts ADD CONSTRAINT attempts_completion_time CHECK (
  completed_at IS NULL OR (
    completed_at >= started_at
    AND seconds <= ceil(extract(epoch FROM (completed_at - started_at))) + 2
  )
);

CREATE FUNCTION enforce_attempt_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE minimum_moves integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id, NEW.player_id, NEW.puzzle_id, NEW.started_at)
        IS DISTINCT FROM ROW(OLD.id, OLD.player_id, OLD.puzzle_id, OLD.started_at) THEN
      RAISE EXCEPTION 'attempt identity and start time are immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.completed_at IS NOT NULL AND
        ROW(NEW.completed_at, NEW.moves, NEW.seconds, NEW.hints, NEW.submission_hash)
        IS DISTINCT FROM ROW(OLD.completed_at, OLD.moves, OLD.seconds, OLD.hints, OLD.submission_hash) THEN
      RAISE EXCEPTION 'first completed result is immutable' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.completed_at IS NOT NULL THEN
    SELECT jsonb_array_length(definition->'nodes') INTO minimum_moves
      FROM puzzles WHERE id = NEW.puzzle_id;
    IF minimum_moves IS NULL OR NEW.moves < minimum_moves THEN
      RAISE EXCEPTION 'moves cannot be below the number of pipes' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER attempts_integrity BEFORE INSERT OR UPDATE ON attempts
  FOR EACH ROW EXECUTE FUNCTION enforce_attempt_integrity();

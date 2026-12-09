-- Issue #625: PostgresAgentEventLog numbered each step's events from its
-- in-memory cache, so a restarted process wrote 0, 1, … again next to the
-- events already stored, leaving duplicate sequences. Renumber every
-- (instance, step) that holds a duplicate contiguously from 0 — no event is
-- dropped, the order is (timestamp, sequence, id), so a restarted step's old
-- and new attempts stay apart — then make the index unique
-- so a duplicate can no longer be stored. Steps without duplicates keep their
-- numbers. Open UIs holding an `afterSequence` cursor on a renumbered step may
-- refetch or skip a few events once.
UPDATE "agent_events" AS target
SET "sequence" = renumbered."new_sequence"
FROM (
  SELECT "id",
    row_number() OVER (
      PARTITION BY "process_instance_id", "step_id"
      ORDER BY "timestamp", "sequence", "id"
    ) - 1 AS "new_sequence"
  FROM "agent_events"
  WHERE ("process_instance_id", "step_id") IN (
    SELECT "process_instance_id", "step_id"
    FROM "agent_events"
    GROUP BY "process_instance_id", "step_id", "sequence"
    HAVING count(*) > 1
  )
) AS renumbered
WHERE target."id" = renumbered."id"
  AND target."sequence" <> renumbered."new_sequence";--> statement-breakpoint
DROP INDEX "agent_events_instance_step_sequence_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "agent_events_instance_step_sequence_idx" ON "agent_events" USING btree ("process_instance_id","step_id","sequence");

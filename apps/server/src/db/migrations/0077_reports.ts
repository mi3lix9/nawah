import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Reports, decisions, suspensions and bans (specs/safety/REPORTS.md).
 * - `report_cases`: what was reported, one open row per item. `stash` is the item's own row, for an accepted appeal.
 * - `reports`: who reported it, with the copy taken at that moment. `reporter_id` null: their account is gone.
 * - `report_files`: the files those copies name. A use, for `unusedMedia`.
 * - `withheld`: items nobody but their author sees, and why: `reports` while they wait, or the ban that hides them.
 * - `decisions`: outlive their report. No foreign key names who decided, so a trusted person's leaving changes nothing.
 * - `sanctions`: the suspension or ban that runs, one per person. `banned_emails` outlives the account.
 * - `parked_channels`: a closed Channel's members and links, taken out of the tables that let people in (as
 *   `parked_rows` for Groups).
 */
export const reports = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE report_cases (
      id text PRIMARY KEY,
      kind text NOT NULL,
      target_id text NOT NULL,
      subject_id text,
      author_id text,
      conversation_id text,
      group_id text,
      excerpt text NOT NULL,
      child boolean NOT NULL DEFAULT false,
      opened_at double precision NOT NULL,
      closed_at double precision,
      reminded_at double precision,
      group_done_at double precision,
      keep boolean NOT NULL DEFAULT false,
      stash jsonb
    )`
  yield* sql`CREATE UNIQUE INDEX report_cases_open ON report_cases (kind, target_id) WHERE closed_at IS NULL`
  yield* sql`CREATE INDEX report_cases_closed ON report_cases (closed_at) WHERE closed_at IS NOT NULL`
  yield* sql`CREATE INDEX report_cases_subject ON report_cases (subject_id)`
  yield* sql`
    CREATE TABLE reports (
      case_id text NOT NULL REFERENCES report_cases (id) ON DELETE CASCADE,
      reporter_id text REFERENCES people (id) ON DELETE SET NULL,
      reason text NOT NULL,
      note text NOT NULL,
      item jsonb NOT NULL,
      earlier jsonb NOT NULL,
      -- It counts towards hiding: the account was old enough and trusted.
      counts boolean NOT NULL,
      made_up boolean NOT NULL DEFAULT false,
      created_at double precision NOT NULL
    )`
  yield* sql`CREATE UNIQUE INDEX reports_one_each ON reports (case_id, reporter_id)`
  yield* sql`CREATE INDEX reports_reporter ON reports (reporter_id, created_at)`
  yield* sql`
    CREATE TABLE report_files (
      case_id text NOT NULL REFERENCES report_cases (id) ON DELETE CASCADE,
      media_id text NOT NULL,
      PRIMARY KEY (case_id, media_id)
    )`
  yield* sql`CREATE INDEX report_files_media ON report_files (media_id)`
  yield* sql`
    CREATE TABLE withheld (
      item_id text NOT NULL,
      by text NOT NULL,
      author_id text,
      PRIMARY KEY (item_id, by)
    )`
  yield* sql`CREATE INDEX withheld_by ON withheld (by)`
  yield* sql`
    CREATE TABLE decisions (
      id text PRIMARY KEY,
      case_id text REFERENCES report_cases (id) ON DELETE SET NULL,
      subject_id text,
      action text NOT NULL,
      kind text NOT NULL,
      target_id text NOT NULL,
      excerpt text NOT NULL,
      reason text NOT NULL,
      neutral boolean NOT NULL,
      days integer,
      until double precision,
      by_id text NOT NULL,
      moderator boolean NOT NULL DEFAULT false,
      at double precision NOT NULL,
      appeal_text text,
      appeal_at double precision,
      appeal_accepted boolean,
      appeal_reply text,
      answered_at double precision,
      undone_at double precision
    )`
  yield* sql`CREATE INDEX decisions_subject ON decisions (subject_id, at DESC)`
  yield* sql`CREATE INDEX decisions_case ON decisions (case_id)`
  yield* sql`
    CREATE TABLE sanctions (
      person_id text PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('suspended', 'banned')),
      until double precision,
      decision_id text NOT NULL,
      CHECK ((kind = 'suspended') = (until IS NOT NULL))
    )`
  yield* sql`CREATE TABLE banned_emails (hash text PRIMARY KEY, until double precision)`
  yield* sql`
    CREATE TABLE report_reviewers (
      person_id text PRIMARY KEY REFERENCES people (id) ON DELETE CASCADE,
      added_at double precision NOT NULL
    )`
  yield* sql`
    CREATE TABLE parked_channels (
      channel_id text NOT NULL REFERENCES channels (id) ON DELETE CASCADE,
      decision_id text NOT NULL,
      source text NOT NULL,
      data jsonb NOT NULL
    )`
  yield* sql`CREATE INDEX parked_channels_channel ON parked_channels (channel_id)`
  yield* sql`ALTER TABLE server_state ADD COLUMN ban_secret text`
  yield* sql`ALTER TABLE inbox_items ADD COLUMN notice text, ADD COLUMN case_id text`
  yield* sql`ALTER TABLE deleted_groups ADD COLUMN decision_id text`
  yield* sql`ALTER TABLE push_deliveries DROP CONSTRAINT push_deliveries_reason_check`
  yield* sql`
    ALTER TABLE push_deliveries ADD CONSTRAINT push_deliveries_reason_check
      CHECK (reason IN ('message', 'mention', 'reply', 'about-me', 'words', 'approval', 'report'))`
  yield* sql`ALTER TABLE push_deliveries DROP CONSTRAINT push_deliveries_check`
  yield* sql`
    ALTER TABLE push_deliveries ADD CONSTRAINT push_deliveries_check
      CHECK ((reason IN ('approval', 'report')) = (inbox_item_id IS NOT NULL))`
})

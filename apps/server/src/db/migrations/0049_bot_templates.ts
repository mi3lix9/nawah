import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/** Bot templates shared on this server, and where a Bot was made from (specs/bot-model/SPEC.md §3). */
export const botTemplates = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  yield* sql`
    CREATE TABLE bot_templates (
      -- Whoever has it may see the template, so it can't be guessed.
      id text PRIMARY KEY,
      author_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      bot_id text REFERENCES bots (id) ON DELETE SET NULL,
      listed boolean NOT NULL,
      -- A server admin took it out of the gallery.
      delisted boolean NOT NULL DEFAULT false,
      created_at double precision NOT NULL,
      deleted_at double precision
    )`
  // A Bot is shared as one template at a time.
  yield* sql`CREATE UNIQUE INDEX bot_templates_bot ON bot_templates (bot_id) WHERE deleted_at IS NULL`
  yield* sql`CREATE INDEX bot_templates_author ON bot_templates (author_id) WHERE deleted_at IS NULL`
  yield* sql`
    CREATE TABLE bot_template_versions (
      template_id text NOT NULL REFERENCES bot_templates (id) ON DELETE CASCADE,
      version integer NOT NULL,
      digest text NOT NULL,
      package jsonb NOT NULL,
      warnings integer NOT NULL,
      created_at double precision NOT NULL,
      -- What the gallery lists, so it never reads whole packages.
      name text NOT NULL GENERATED ALWAYS AS (package ->> 'name') STORED,
      description text NOT NULL GENERATED ALWAYS AS (package ->> 'description') STORED,
      category text NOT NULL GENERATED ALWAYS AS (package ->> 'category') STORED,
      license text GENERATED ALWAYS AS (package ->> 'license') STORED,
      author_name text GENERATED ALWAYS AS (package #>> '{author,name}') STORED,
      author_url text GENERATED ALWAYS AS (package #>> '{author,url}') STORED,
      PRIMARY KEY (template_id, version)
    )`

  // What a server admin keeps out of the gallery, whichever template it comes in: an author's content, or (digest '')
  // everything of an author.
  yield* sql`
    CREATE TABLE bot_template_delistings (
      author_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      digest text NOT NULL,
      PRIMARY KEY (author_id, digest)
    )`

  // What a person was shown from outside this server, for a day: their Bot is made from exactly that.
  yield* sql`
    CREATE TABLE template_previews (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      ref text NOT NULL,
      digest text NOT NULL,
      source jsonb NOT NULL,
      package jsonb NOT NULL,
      created_at double precision NOT NULL,
      PRIMARY KEY (person_id, ref, digest)
    )`
  yield* sql`CREATE INDEX template_previews_digest ON template_previews (digest)`
  yield* sql`CREATE INDEX template_previews_created ON template_previews (created_at)`

  yield* sql`
    ALTER TABLE bots
      -- Where it came from: the template, its version or commit, GitHub's own numbers and the digest.
      ADD COLUMN template_source jsonb,
      -- The package it was made from or last updated to, to tell an update from the owner's own edits.
      ADD COLUMN template_package jsonb,
      -- The skills it has now.
      ADD COLUMN template_skills jsonb NOT NULL DEFAULT '[]'`
})

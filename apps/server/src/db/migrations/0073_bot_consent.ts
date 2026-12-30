import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * Ask before a person's words go to an AI company (specs/bot-consent/SPEC.md).
 * - `bots.ai_company`, `ai_company_name`: `aiCompanyOf` its model. Here only T3's own providers and "the owner's
 *   choice" are known; another provider gets T3's name for it when its computer is next on.
 * - `ai_consents`: a person's answer, for one Bot (outside the Groups it is in) or for a Group's Bots, per company.
 * - `outside_contacts.ai_companies`: the companies a website visitor allowed.
 * - `bot_may_read`: may this Bot read what this author wrote here? The one rule every path asks.
 *
 * Nobody was asked yet, and a T3 thread goes to the AI company whole with every turn: those of Groups, Channels and guest
 * turns hold words of people who weren't asked, so none of them goes on (`moved_away`).
 */
export const botConsent = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    ALTER TABLE bots
      ADD COLUMN ai_company text NOT NULL DEFAULT '',
      ADD COLUMN ai_company_name text,
      ADD COLUMN privacy_url text,
      ADD COLUMN website_url text`
  yield* sql`
    UPDATE bots SET
      ai_company = CASE WHEN model IS NULL THEN 'owner:' || owner_id ELSE CASE model ->> 'instanceId'
        WHEN 'claudeAgent' THEN 'anthropic' WHEN 'codex' THEN 'openai' WHEN 'cursor' THEN 'cursor'
        WHEN 'grok' THEN 'xai' WHEN 'gemini' THEN 'google'
        ELSE 'custom:' || lower(model ->> 'instanceId') END END,
      ai_company_name = CASE WHEN model IS NULL THEN NULL ELSE CASE model ->> 'instanceId'
        WHEN 'claudeAgent' THEN 'Anthropic' WHEN 'codex' THEN 'OpenAI' WHEN 'cursor' THEN 'Cursor'
        WHEN 'grok' THEN 'xAI' WHEN 'gemini' THEN 'Google'
        ELSE model ->> 'instanceId' END END`
  yield* sql`
    CREATE TABLE ai_consents (
      person_id text NOT NULL REFERENCES people (id) ON DELETE CASCADE,
      bot_id text REFERENCES bots (id) ON DELETE CASCADE,
      group_id text REFERENCES groups (id) ON DELETE CASCADE,
      company text NOT NULL,
      company_name text,
      allowed boolean NOT NULL,
      decided_at double precision NOT NULL,
      CHECK ((bot_id IS NULL) <> (group_id IS NULL))
    )`
  yield* sql`CREATE UNIQUE INDEX ai_consents_bot ON ai_consents (person_id, bot_id, company) WHERE bot_id IS NOT NULL`
  yield* sql`CREATE UNIQUE INDEX ai_consents_group ON ai_consents (person_id, group_id, company) WHERE group_id IS NOT NULL`
  yield* sql`ALTER TABLE outside_contacts ADD COLUMN ai_companies text[] NOT NULL DEFAULT '{}'`
  yield* sql`
    CREATE FUNCTION bot_may_read(bot text, author text, conversation text) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT CASE
        WHEN author LIKE 'p\\_%' THEN COALESCE((
          SELECT b.owner_id = author OR EXISTS (
            SELECT 1 FROM ai_consents a
            WHERE a.person_id = author AND a.company = b.ai_company AND a.allowed
              AND CASE WHEN gm.member_id IS NULL THEN a.bot_id = b.id ELSE a.group_id = gm.group_id END)
          FROM bots b LEFT JOIN conversations c ON c.id = conversation
            LEFT JOIN group_members gm ON gm.group_id = c.group_id AND gm.member_id = b.id
          WHERE b.id = bot), false)
        -- Only the web chat has a screen of ours to ask on.
        WHEN author LIKE 'x\\_%' THEN COALESCE((
          SELECT cn.kind <> 'web-chat' OR b.ai_company = ANY (oc.ai_companies)
          FROM outside_contacts oc JOIN connections cn ON cn.id = oc.connection_id JOIN bots b ON b.id = bot
          WHERE oc.id = author), false)
        ELSE true END
    $$`
  yield* sql`
    UPDATE bot_turns t SET moved_away = true FROM conversations c
    WHERE c.id = t.conversation_id AND c.kind <> 'bot-chat' AND t.state <> 'queued' AND t.t3_thread_id IS NOT NULL`
})

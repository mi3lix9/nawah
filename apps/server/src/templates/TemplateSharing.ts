import {
  type Automation,
  type BotId,
  type BotTemplatePackage,
  Conflict,
  type DraftAutomation,
  type DraftSkill,
  findMentionTokens,
  Forbidden,
  Invalid,
  MAX_TEMPLATE_AUTOMATIONS,
  MAX_TEMPLATES_PER_PERSON,
  NotFound,
  type PersonId,
  RateLimited,
  type SharedTemplate,
  type TemplateDraft,
  type TemplateEdits,
  type TemplateId,
  type TemplatePhoto,
  type TemplateSkill,
  TemplateSkillName,
  TemplateTrigger,
} from "@nawah/contracts"
import { cleanPhoto, finishDraft, hasErrors, warning } from "@nawah/templates"
import { Context, Effect, Layer, Result, Schema } from "effect"
import { Base64 } from "effect/encoding"
import { SqlClient } from "effect/sql"
import { AutomationService } from "../automations/AutomationService.ts"
import { BotService } from "../bots/BotService.ts"
import { slidingLimiter } from "../connections/limiter.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { asMember, now, randomToken } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { blockOf, canUnlist, isDelisted, loadBlocklist, readSkillsRow } from "./source.ts"
import { TemplateSettings } from "./TemplateSettings.ts"

const HOUR = 60 * 60_000
/** Each one may read skills from the owner's computer. */
export const DRAFTS_PER_HOUR = 120
export const PUBLISHES_PER_HOUR = 20
/** Older ones go: a Bot keeps the package it was made from. */
const KEEP_VERSIONS = 20

const isSkillName = Schema.is(TemplateSkillName)
const isTemplateTrigger = Schema.is(TemplateTrigger)

/** Sharing a Bot as a template on this server (specs/bot-model/SPEC.md §3). */
export class TemplateSharing extends Context.Service<
  TemplateSharing,
  {
    readonly draft: (
      me: PersonId,
      botId: BotId,
      edits: TemplateEdits,
      forPublic: boolean,
    ) => Effect.Effect<TemplateDraft, NotFound | Forbidden | Invalid | RateLimited>
    readonly publish: (
      me: PersonId,
      botId: BotId,
      edits: TemplateEdits,
      digest: string,
      listed: boolean,
    ) => Effect.Effect<SharedTemplate, NotFound | Forbidden | Invalid | Conflict | RateLimited>
    /** The author only. The text goes; Bots made from it have their own copy. */
    readonly unpublish: (me: PersonId, id: TemplateId) => Effect.Effect<void, NotFound>
    /** A server admin only. `author`: everything this template's author shares, now and later. */
    readonly unlist: (
      me: PersonId,
      id: TemplateId,
      unlisted: boolean,
      author: boolean,
    ) => Effect.Effect<void, NotFound | Forbidden>
  }
>()("@nawah/server/templates/TemplateSharing") {
  static readonly layer = Layer.effect(
    TemplateSharing,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const bots = yield* BotService
      const automations = yield* AutomationService
      const connectors = yield* ConnectorService
      const photos = yield* AccountPhotos
      const settings = yield* TemplateSettings
      const workspace = yield* Workspace
      const drafts = slidingLimiter(DRAFTS_PER_HOUR, HOUR)
      const publishes = slidingLimiter(PUBLISHES_PER_HOUR, HOUR)
      const admit = (limiter: typeof drafts, me: PersonId) =>
        Effect.flatMap(now, (t) =>
          limiter.hit(me, t) ? Effect.void : Effect.fail(new RateLimited({ retryAfterMs: limiter.wait(me, t) })),
        )

      /** One at a time for an author: counting, numbering versions, taking back and an admin's say. */
      const lockAuthor = (author: PersonId) => sql`SELECT pg_advisory_xact_lock(hashtext(${`bot_templates:${author}`}))`

      const sharedAs = (botId: BotId) =>
        sql<SharedTemplate>`
          SELECT t.id, v.version, v.digest, t.listed AND NOT ${isDelisted(sql)} AS listed, ${isDelisted(sql)} AS delisted,
                 v.created_at AS updated_at
          FROM bot_templates t JOIN bot_template_versions v ON v.template_id = t.id
          WHERE t.bot_id = ${botId} AND t.deleted_at IS NULL ORDER BY v.version DESC LIMIT 1`.pipe(
          Effect.map((rows) => rows[0] ?? null),
          Effect.orDie,
        )

      /** Names of people and Bots here mean nothing elsewhere, and are theirs to give. */
      const withoutPeople = Effect.fnUntraced(function* (text: string) {
        const tokens = findMentionTokens(text)
        if (tokens.length === 0) return text
        const known = yield* sql<{ handle: string }>`
          SELECT handle FROM accounts WHERE ${sql.in("handle", [...new Set(tokens.map((token) => token.handle))])}`.pipe(
          Effect.orDie,
        )
        const handles = new Set(known.map((r) => r.handle))
        return tokens
          .filter((token) => handles.has(token.handle))
          .reduceRight((left, token) => `${left.slice(0, token.start)}someone${left.slice(token.end)}`, text)
      })

      const photoOf = Effect.fnUntraced(function* (me: PersonId, botId: BotId) {
        const photo = yield* photos.photo(me, asMember(botId)).pipe(Effect.orElseSucceed(() => null))
        const bytes = photo === null ? null : Result.getOrNull(Base64.decode(photo.data))
        if (bytes === null) return { photo: null, cleaned: true }
        // When and where it was taken stays with the owner.
        const clean = cleanPhoto(bytes)
        const cleaned: TemplatePhoto | null =
          clean === null ? null : { mediaType: clean.mediaType, data: Base64.encode(clean.bytes) }
        return { photo: cleaned, cleaned: clean !== null }
      })

      /** Every skill the owner could share, and the files of the ones they chose. */
      const skillsOf = Effect.fnUntraced(function* (
        bot: NonNullable<Effect.Success<ReturnType<typeof bots.load>>>,
        chosen: ReadonlyArray<string>,
      ) {
        const [row] = yield* sql<{ skills: string }>`
          SELECT template_skills::text AS skills FROM bots WHERE id = ${bot.id}`.pipe(Effect.orDie)
        // The ones from its own template are here as their author wrote them; on the computer they were rewritten.
        const own = readSkillsRow(row!.skills)
        const computer = yield* connectors.skillsState(bot.connectorId)
        const place = [bot.connectorId, bot.t3ProjectId, bot.handle, bot.model] as const
        const live = computer === "ready" ? yield* connectors.skills(...place) : []
        const listed = [
          ...own.map(({ name }) => {
            const found = live.find((skill) => skill.name === name)
            return { name, description: found?.description ?? null, place: "bot" as const }
          }),
          ...live.filter(({ name }) => !own.some((skill) => skill.name === name)),
        ]
        const unknown = chosen.find((name) => !listed.some((skill) => skill.name === name))
        if (unknown !== undefined)
          return yield* new Invalid({
            message:
              computer === "ready"
                ? `This Bot has no skill "${unknown}"`
                : computer === "offline"
                  ? "Your computer is offline, so its skills can't be read"
                  : "Update nawah-connector on this computer to share its skills",
          })
        const skills: Array<TemplateSkill> = []
        const shown = yield* Effect.forEach(
          listed,
          (skill): Effect.Effect<DraftSkill> =>
            Effect.gen(function* () {
              const about = { ...skill, included: false, problem: null, leftOut: [] }
              if (!isSkillName(skill.name))
                return { ...about, problem: "Its name has something other than lower-case letters, digits and dashes" }
              if (!chosen.includes(skill.name)) return about
              const kept = own.find((one) => one.name === skill.name)
              if (kept) {
                skills.push(kept)
                return { ...about, included: true }
              }
              return yield* connectors.readSkill(...place, skill.name).pipe(
                Effect.map(({ files, leftOut }) => {
                  skills.push({ name: skill.name, files })
                  return { ...about, included: true, leftOut }
                }),
                Effect.catch((e) => Effect.succeed({ ...about, problem: e.message })),
              )
            }),
          { concurrency: 3 },
        )
        return { computer, shown, skills: skills.sort((a, b) => (a.name < b.name ? -1 : 1)) }
      })

      const automationsOf = Effect.fnUntraced(function* (
        me: PersonId,
        botId: BotId,
        chosen: ReadonlyArray<string> | undefined,
      ) {
        const t = yield* now
        const all = yield* automations.list(me, botId)
        if (chosen?.some((id) => !all.some((a) => a.id === id)))
          return yield* new Invalid({ message: "This Bot has no such automation" })
        const problemOf = ({ when }: Automation): DraftAutomation["problem"] =>
          !isTemplateTrigger(when) ? "place" : when._tag === "once" && when.at <= t ? "past" : null
        // The ones the Bot made for itself may repeat what it was told: only by choice.
        const usual = all.filter((a) => a.createdBy === "owner" && problemOf(a) === null)
        const wanted = new Set<string>(chosen ?? usual.slice(0, MAX_TEMPLATE_AUTOMATIONS).map((a) => a.id))
        const included = all.filter((a) => wanted.has(a.id) && problemOf(a) === null)
        return {
          shown: all.map((a): DraftAutomation => ({
            id: a.id,
            name: a.name,
            included: included.includes(a),
            problem: problemOf(a),
          })),
          // Only these three: where it posts, its hours, its notes and its runs stay here.
          automations: yield* Effect.forEach(included, ({ name, prompt, when }) =>
            Effect.map(Effect.all([withoutPeople(name), withoutPeople(prompt)]), ([name, prompt]) => ({
              name: name.slice(0, 60),
              prompt: prompt.slice(0, 4000),
              when: when as TemplateTrigger,
            })),
          ),
        }
      })

      const build = Effect.fn("TemplateSharing.build")(function* (
        me: PersonId,
        botId: BotId,
        edits: TemplateEdits,
        forPublic: boolean,
      ) {
        const bot = yield* bots.requireOwner(me, botId)
        yield* admit(drafts, me)
        const [about] = yield* sql<{ role: string; myName: string }>`
          SELECT b.role, a.display_name AS my_name FROM bots b JOIN accounts a ON a.id = b.owner_id
          WHERE b.id = ${botId}`.pipe(Effect.orDie)
        const skills = yield* skillsOf(bot, edits.skills ?? [])
        const planned = yield* automationsOf(me, botId, edits.automations)
        const { photo, cleaned } = edits.photo === false ? { photo: null, cleaned: true } : yield* photoOf(me, botId)
        const candidate: BotTemplatePackage = {
          schema: 1,
          name: edits.name ?? bot.displayName,
          description: edits.description ?? (about!.role.trim().slice(0, 300) || bot.displayName),
          category: edits.category ?? "assistant",
          license: edits.license ?? null,
          licenseText: edits.licenseText ?? null,
          author: edits.author === undefined ? { name: about!.myName } : edits.author,
          photo,
          soul: edits.soul ?? bot.soul,
          instructions: edits.instructions ?? bot.instructions,
          chatMode: edits.chatMode ?? bot.chatMode,
          skills: skills.skills,
          automations: planned.automations,
          connect: edits.connect ?? [],
          firstTask: edits.firstTask ?? null,
        }
        const more = [
          ...(cleaned
            ? []
            : [warning("file-type", "Can't be cleaned of its metadata, so it was left out.", { field: "photo" })]),
          ...skills.shown
            .filter((skill) => skill.leftOut.length > 0)
            .map(({ name, leftOut }) =>
              warning("hidden-file", `Files were left out: ${leftOut.length}.`, { file: `skills/${name}` }),
            ),
        ]
        return {
          ...finishDraft(candidate, { forPublic, more }),
          skills: skills.shown,
          computer: skills.computer,
          automations: planned.shown,
        }
      })

      const draft = Effect.fn("TemplateSharing.draft")(function* (
        me: PersonId,
        botId: BotId,
        edits: TemplateEdits,
        forPublic: boolean,
      ) {
        return { ...(yield* build(me, botId, edits, forPublic)), shared: yield* sharedAs(botId) }
      })

      const publish = Effect.fn("TemplateSharing.publish")(function* (
        me: PersonId,
        botId: BotId,
        edits: TemplateEdits,
        digest: string,
        listed: boolean,
      ) {
        yield* bots.requireOwner(me, botId)
        yield* admit(publishes, me)
        const { package: pkg, digest: made, findings } = yield* build(me, botId, edits, false)
        if (pkg === null || hasErrors(findings))
          return yield* new Invalid({ message: findings[0]?.message ?? "This template has errors" })
        if (made !== digest)
          return yield* new Conflict({ message: "The Bot has changed since you looked at it. Look at it again." })
        const ref = { _tag: "server", id: "" as TemplateId } as const
        const blocklist = yield* loadBlocklist(sql).pipe(Effect.orDie)
        if (blockOf(blocklist, { ref, repositoryId: null, ownerId: null, digest }) !== null)
          return yield* new Invalid({ message: "This template was taken down, so it can't be shared" })
        const t = yield* now
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockAuthor(me)
              const before = yield* sharedAs(botId)
              const id = before?.id ?? (`tp_${randomToken()}` as TemplateId)
              if (before) yield* sql`UPDATE bot_templates SET listed = ${listed} WHERE id = ${id}`
              else {
                const [{ n } = { n: 0 }] = yield* sql<{ n: number }>`
                  SELECT count(*)::int AS n FROM bot_templates WHERE author_id = ${me} AND deleted_at IS NULL`
                if (n >= MAX_TEMPLATES_PER_PERSON)
                  return yield* new Invalid({
                    message: `You can share at most ${MAX_TEMPLATES_PER_PERSON} templates. Take one back first.`,
                  })
                // Taken back and shared again, it is still the Bot an admin took out.
                yield* sql`
                  INSERT INTO bot_templates (id, author_id, bot_id, listed, delisted, created_at)
                  VALUES (${id}, ${me}, ${botId}, ${listed}, EXISTS (
                    SELECT 1 FROM bot_templates WHERE bot_id = ${botId} AND delisted), ${t})`
              }
              yield* sql`
                UPDATE bot_templates SET delisted = true WHERE id = ${id} AND EXISTS (
                  SELECT 1 FROM bot_template_delistings WHERE author_id = ${me} AND digest = ${digest})`
              if (before?.digest === digest) return
              const version = (before?.version ?? 0) + 1
              yield* sql`
                INSERT INTO bot_template_versions (template_id, version, digest, package, warnings, created_at)
                VALUES (${id}, ${version}, ${digest}, ${JSON.stringify(pkg)}::jsonb, ${findings.length}, ${t})`
              yield* sql`
                DELETE FROM bot_template_versions WHERE template_id = ${id} AND version <= ${version - KEEP_VERSIONS}`
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        return (yield* sharedAs(botId))!
      })

      const unpublish = Effect.fn("TemplateSharing.unpublish")(function* (me: PersonId, id: TemplateId) {
        const gone = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockAuthor(me)
              const rows = yield* sql`
                UPDATE bot_templates SET deleted_at = ${yield* now}
                WHERE id = ${id} AND author_id = ${me} AND deleted_at IS NULL RETURNING id`
              if (rows.length > 0) yield* sql`DELETE FROM bot_template_versions WHERE template_id = ${id}`
              return rows.length > 0
            }),
          )
          .pipe(Effect.orDie)
        if (!gone) return yield* new NotFound({ what: "template", id })
      })

      const unlist = Effect.fn("TemplateSharing.unlist")(function* (
        me: PersonId,
        id: TemplateId,
        unlisted: boolean,
        author: boolean,
      ) {
        if (!(yield* canUnlist(workspace, settings, me)))
          return yield* new Forbidden({ message: "Only a server admin can do this" })
        const [row] = yield* sql<{ authorId: PersonId; botId: BotId | null }>`
          SELECT author_id, bot_id FROM bot_templates WHERE id = ${id} AND deleted_at IS NULL`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: "template", id })
        const { authorId, botId } = row
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockAuthor(authorId)
              // The Bot's earlier templates too: letting it back in is about the Bot.
              if (!author)
                yield* sql`UPDATE bot_templates SET delisted = ${unlisted} WHERE id = ${id} OR bot_id = ${botId}`
              const digests = author
                ? sql`SELECT ${authorId}, ''`
                : sql`SELECT DISTINCT ${authorId}, digest FROM bot_template_versions WHERE template_id = ${id}`
              if (unlisted) yield* sql`INSERT INTO bot_template_delistings ${digests} ON CONFLICT DO NOTHING`
              else yield* sql`DELETE FROM bot_template_delistings WHERE (author_id, digest) IN (${digests})`
            }),
          )
          .pipe(Effect.orDie)
      })

      return TemplateSharing.of({ draft, publish, unpublish, unlist })
    }),
  )
}

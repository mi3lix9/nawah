import {
  type BotTemplatePackage,
  Invalid,
  MAX_TEMPLATE_TEXT,
  NotFound,
  RateLimited,
  type GithubTemplates,
  type ImportedTemplate,
  type ImportFile,
  type PersonId,
  type TemplateFinding,
  type TemplateId,
  type TemplateIndexEntry,
  type TemplateListing,
  type TemplateOrigin,
  type TemplatePage,
  type TemplatePreview,
  type TemplateRef,
  type TemplateSort,
  type TemplateStatus,
  type TemplateTab,
} from "@nawah/contracts"
import {
  browseTemplates,
  githubFolderLink,
  hasErrors,
  importTemplate,
  parseGithubLink,
  type ReadTemplate,
  scanPackage,
  type TemplateFile,
} from "@nawah/templates"
import { NAWAH_TEMPLATES } from "@nawah/templates/nawah"
import { Context, Effect, Layer, Result } from "effect"
import { Base64 } from "effect/encoding"
import { SqlClient } from "effect/sql"
import { slidingLimiter } from "../connections/limiter.ts"
import { Remote } from "../media/Remote.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { type GithubAnswer, type GithubFolder, readGithub } from "./github.ts"
import {
  blockOf,
  canUnlist,
  isDelisted,
  loadBlocklist,
  readPackageRow,
  readSource,
  type TemplateOriginRow,
} from "./source.ts"
import { TemplateGallery } from "./TemplateGallery.ts"
import { TemplateSettings } from "./TemplateSettings.ts"

const HOUR = 60 * 60_000
/**
 * Links one person may have read from GitHub in an hour. Each takes three requests, and without a token GitHub allows
 * the whole server 60.
 */
export const GITHUB_READS_PER_HOUR = { token: 30, noToken: 5 }
/** Packages from the public gallery, which comes from another host than GitHub's counted API. */
const GALLERY_READS_PER_HOUR = 60
/** The same link read again within this time answers what it did. */
const KEEP_LINK_MS = 10 * 60_000
/** Each can be 1 MB. */
const KEEP_LINKS = 20
/** Files read by one person in an hour. */
export const IMPORTS_PER_HOUR = 60
/** What a person was shown is kept a day, and so many of them: each can be 1 MB. */
const KEEP_PREVIEW_MS = 24 * HOUR
const KEEP_PREVIEWS = 10
/** This server's templates that the gallery goes through, newest first. */
const MAX_SERVER_TEMPLATES = 2000

/** A template with everything a Bot is made from. */
export interface FoundTemplate {
  readonly source: TemplateOriginRow
  readonly package: BotTemplatePackage
}

interface ServerRow {
  readonly id: TemplateId
  readonly authorId: PersonId
  readonly authorName: string
  readonly listed: boolean
  readonly delisted: boolean
  readonly version: number
  readonly digest: string
  readonly name: string
  readonly description: string
  readonly category: string
  readonly license: string | null
  readonly packageAuthor: string | null
  readonly packageAuthorUrl: string | null
  readonly warnings: number
  readonly updatedAt: number
}

/** The templates a person can find, look at and use (specs/bot-model/SPEC.md §3 and §4). */
export class TemplateService extends Context.Service<
  TemplateService,
  {
    readonly list: (
      me: PersonId,
      query: {
        readonly tab: TemplateTab
        readonly query?: string
        readonly category?: string
        readonly sort?: TemplateSort
        readonly cursor?: string
      },
    ) => Effect.Effect<TemplatePage>
    readonly get: (me: PersonId, ref: TemplateRef) => Effect.Effect<TemplatePreview, NotFound | Invalid | RateLimited>
    readonly resolveGithub: (
      me: PersonId,
      link: string,
    ) => Effect.Effect<GithubTemplates, NotFound | Invalid | RateLimited>
    readonly importFile: (
      me: PersonId,
      input: { readonly text?: string; readonly files?: ReadonlyArray<ImportFile> },
    ) => Effect.Effect<ImportedTemplate, Invalid | RateLimited>
    /** Exactly the content `me` was shown, still allowed to be used: not unpublished, not taken down. */
    readonly exact: (
      me: PersonId,
      ref: TemplateRef,
      digest: string,
    ) => Effect.Effect<FoundTemplate, NotFound | Invalid | RateLimited>
    /** The newest version of what a Bot was made from, shown to `me`; null when it is gone, taken down or a file. */
    readonly latest: (
      me: PersonId,
      source: TemplateOriginRow,
    ) => Effect.Effect<TemplatePreview | null, Invalid | RateLimited>
    /** `latest`'s answer of up to a day ago, by its digest. */
    readonly shown: (
      me: PersonId,
      source: TemplateOriginRow,
      digest: string,
    ) => Effect.Effect<FoundTemplate, NotFound | Invalid | RateLimited>
  }
>()("@nawah/server/templates/TemplateService") {
  static readonly layer = Layer.effect(
    TemplateService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const gallery = yield* TemplateGallery
      const remote = yield* Remote
      const settings = yield* TemplateSettings
      const workspace = yield* Workspace
      const githubReads = slidingLimiter(
        settings.githubToken === null ? GITHUB_READS_PER_HOUR.noToken : GITHUB_READS_PER_HOUR.token,
        HOUR,
      )
      const galleryReads = slidingLimiter(GALLERY_READS_PER_HOUR, HOUR)
      const links = new Map<string, { readonly at: number; readonly answer: GithubAnswer }>()
      const imports = slidingLimiter(IMPORTS_PER_HOUR, HOUR)

      const admit = (limiter: typeof githubReads, me: PersonId) =>
        Effect.flatMap(now, (t) =>
          limiter.hit(me, t) ? Effect.void : Effect.fail(new RateLimited({ retryAfterMs: limiter.wait(me, t) })),
        )

      const status = (
        origin: TemplateOrigin,
        known: Partial<TemplateStatus> & Pick<TemplateStatus, "checked" | "listed" | "blocked">,
      ): TemplateStatus => ({ origin, delisted: false, mine: false, canUnlist: false, ...known })

      // ---- what a person was shown ---------------------------------------------------------------------------

      const remember = Effect.fnUntraced(function* (me: PersonId, found: FoundTemplate) {
        const t = yield* now
        const ref = JSON.stringify(found.source.ref)
        yield* sql`
          INSERT INTO template_previews (person_id, ref, digest, source, package, created_at)
          VALUES (${me}, ${ref}, ${found.source.digest}, ${JSON.stringify(found.source)}::jsonb,
                  ${JSON.stringify(found.package)}::jsonb, ${t})
          ON CONFLICT (person_id, ref, digest) DO UPDATE SET source = EXCLUDED.source, created_at = EXCLUDED.created_at`
        yield* sql`
          DELETE FROM template_previews WHERE created_at < ${t - KEEP_PREVIEW_MS} OR (person_id = ${me} AND (ref, digest) NOT IN (
            SELECT ref, digest FROM template_previews WHERE person_id = ${me} ORDER BY created_at DESC LIMIT ${KEEP_PREVIEWS}))`
      }, Effect.orDie)

      const remembered = (me: PersonId, digest: string) =>
        sql<{ source: string; package: string }>`
          SELECT source::text AS source, package::text AS package FROM template_previews
          WHERE person_id = ${me} AND digest = ${digest} ORDER BY created_at DESC`.pipe(
          Effect.map((rows) =>
            rows.map((r): FoundTemplate => ({ source: readSource(r.source), package: readPackageRow(r.package) })),
          ),
          Effect.orDie,
        )

      // ---- each place a template can be in -------------------------------------------------------------------

      const nawahSource = (template: (typeof NAWAH_TEMPLATES)[number]): TemplateOriginRow => ({
        ref: { _tag: "nawah", id: template.id },
        name: template.package.name,
        version: null,
        commit: null,
        digest: template.digest,
        repositoryId: null,
        ownerId: null,
      })

      const preview = (
        { source, package: pkg }: FoundTemplate,
        about: Pick<TemplatePreview, "status" | "url" | "stars" | "updatedAt">,
        findings: ReadonlyArray<TemplateFinding> = scanPackage(pkg),
      ): TemplatePreview => ({
        ref: source.ref,
        digest: source.digest,
        ...about,
        needsOwnFolder: pkg.skills.length > 0,
        version: source.version,
        commit: source.commit,
        package: pkg,
        findings,
      })

      const nawahPreview = Effect.fnUntraced(function* (id: string) {
        const template = NAWAH_TEMPLATES.find((t) => t.id === id)
        if (!template) return yield* new NotFound({ what: "template", id })
        const source = nawahSource(template)
        const blocked = blockOf(yield* loadBlocklist(sql).pipe(Effect.orDie), source)
        return preview(
          { source, package: template.package },
          {
            status: status("nawah", { checked: true, listed: true, blocked }),
            url: null,
            stars: null,
            updatedAt: null,
          },
        )
      })

      /** This server's templates, but those of people who are out of the workspace; the caller decides who may see them. */
      const serverRows = (where: ReturnType<typeof sql.literal>, limit = MAX_SERVER_TEMPLATES) =>
        sql<ServerRow>`
          SELECT t.id, t.author_id, a.display_name AS author_name, t.listed, ${isDelisted(sql)} AS delisted, v.version, v.digest, v.name,
                 v.description, v.category, v.license, v.author_name AS package_author,
                 v.author_url AS package_author_url, v.warnings, v.created_at AS updated_at
          FROM bot_templates t JOIN accounts a ON a.id = t.author_id
            JOIN LATERAL (SELECT * FROM bot_template_versions x WHERE x.template_id = t.id ORDER BY x.version DESC LIMIT 1) v ON true
          WHERE t.deleted_at IS NULL AND ${workspace.isMember(sql`t.author_id`)} AND ${where} ORDER BY v.created_at DESC, t.id LIMIT ${limit}`.pipe(
          Effect.orDie,
        )

      const serverStatus = (me: PersonId, admin: boolean, row: ServerRow, blocked: TemplateStatus["blocked"]) =>
        status("server", {
          checked: true,
          listed: row.listed && !row.delisted,
          delisted: row.delisted,
          blocked,
          mine: row.authorId === me,
          canUnlist: admin,
        })

      const serverSource = (row: Pick<ServerRow, "id" | "name" | "version" | "digest">): TemplateOriginRow => ({
        ref: { _tag: "server", id: row.id },
        name: row.name,
        version: row.version,
        commit: null,
        digest: row.digest,
        repositoryId: null,
        ownerId: null,
      })

      /** Whoever has the id may see it: the id is the permission. `digest`: that version; left out: the newest. */
      const serverTemplate = Effect.fnUntraced(function* (id: TemplateId, digest: string | null) {
        const [row] = yield* serverRows(sql`t.id = ${id}`, 1)
        if (!row) return yield* new NotFound({ what: "template", id })
        const [found] = yield* sql<{ version: number; package: string }>`
          SELECT version, package::text AS package FROM bot_template_versions
          WHERE template_id = ${id} AND digest = ${digest ?? row.digest} ORDER BY version DESC LIMIT 1`.pipe(
          Effect.orDie,
        )
        if (!found) return yield* CHANGED
        const pkg = readPackageRow(found.package)
        const source = serverSource({ id, name: pkg.name, version: found.version, digest: digest ?? row.digest })
        return { row, source, package: pkg }
      })

      const serverPreview = Effect.fnUntraced(function* (me: PersonId, id: TemplateId) {
        const { row, ...found } = yield* serverTemplate(id, null)
        const blocked = blockOf(yield* loadBlocklist(sql).pipe(Effect.orDie), found.source)
        return preview(found, {
          status: serverStatus(me, yield* canUnlist(workspace, settings, me), row, blocked),
          url: null,
          stars: null,
          updatedAt: row.updatedAt,
        })
      })

      const entrySource = (entry: TemplateIndexEntry): TemplateOriginRow => ({
        ref: { _tag: "github", repository: entry.repository, path: entry.path },
        name: entry.name,
        version: null,
        commit: entry.commit,
        digest: entry.digest,
        repositoryId: entry.repositoryId,
        ownerId: entry.ownerId,
      })

      const galleryPreview = Effect.fnUntraced(function* (me: PersonId, entry: TemplateIndexEntry) {
        const source = entrySource(entry)
        // Public content that is named by its digest: whoever was shown it, it is the same.
        const [kept] = yield* sql<{ package: string }>`
          SELECT package::text AS package FROM template_previews WHERE digest = ${entry.digest} LIMIT 1`.pipe(
          Effect.orDie,
        )
        if (!kept) yield* admit(galleryReads, me)
        const found = { source, package: kept ? readPackageRow(kept.package) : yield* gallery.package(entry) }
        const blocked = blockOf(yield* loadBlocklist(sql).pipe(Effect.orDie), source)
        yield* remember(me, found)
        return preview(found, {
          status: status(entry.source, { checked: true, listed: true, blocked }),
          url: entry.url,
          stars: entry.stars,
          updatedAt: entry.updatedAt,
        })
      })

      /** A template just read from GitHub; null with errors, which its findings say. */
      const githubPreview = Effect.fnUntraced(function* (
        me: PersonId,
        folder: GithubFolder & { readonly read: ReadTemplate },
      ) {
        const { package: pkg, digest, findings } = folder.read
        if (pkg === null || digest === null || hasErrors(findings)) return null
        const source: TemplateOriginRow = {
          ref: { _tag: "github", repository: folder.repository, path: folder.path },
          name: pkg.name,
          version: null,
          commit: folder.commit,
          digest,
          repositoryId: folder.repositoryId,
          ownerId: folder.ownerId,
        }
        const entry = yield* gallery.entry(folder.repository, folder.path)
        const checked =
          entry !== null &&
          entry.digest === digest &&
          (entry.repositoryId === null || entry.repositoryId === folder.repositoryId)
        const blocked = blockOf(yield* loadBlocklist(sql).pipe(Effect.orDie), source)
        yield* remember(me, { source, package: pkg })
        return preview(
          { source, package: pkg },
          {
            status: status(checked ? entry.source : "github", { checked, listed: checked, blocked }),
            url: githubFolderLink(folder.repository, folder.commit, folder.path),
            stars: folder.stars,
            updatedAt: checked ? entry.updatedAt : null,
          },
          findings,
        )
      })

      const fromGithub = Effect.fnUntraced(function* (me: PersonId, ...[from, where]: Parameters<typeof readGithub>) {
        // GitHub takes a repository's name in any case, but not a folder's.
        const key = JSON.stringify(["repository" in from ? from.repository.toLowerCase() : from.repositoryId, where])
        const t = yield* now
        const kept = links.get(key)
        if (kept && t - kept.at < KEEP_LINK_MS) return kept.answer
        yield* admit(githubReads, me)
        const answer = yield* readGithub(from, where).pipe(
          Effect.provideService(Remote, remote),
          Effect.provideService(TemplateSettings, settings),
        )
        links.delete(key)
        links.set(key, { at: t, answer })
        if (links.size > KEEP_LINKS) links.delete(links.keys().next().value!)
        return answer
      })

      /** The template in one folder, no other one near it. */
      const githubFolder = Effect.fnUntraced(function* (
        me: PersonId,
        from: Parameters<typeof readGithub>[0],
        path: string,
        name: string,
      ) {
        const answer = yield* fromGithub(me, from, { path })
        if (answer._tag === "choices" || answer.path !== path)
          return yield* new NotFound({ what: "template", id: `${name}/${path}` })
        return answer
      })

      // ---- the service ---------------------------------------------------------------------------------------

      const get = Effect.fn("TemplateService.get")(function* (me: PersonId, ref: TemplateRef) {
        switch (ref._tag) {
          case "nawah":
            return yield* nawahPreview(ref.id)
          case "server":
            return yield* serverPreview(me, ref.id)
          case "file":
            return yield* new Invalid({ message: "Open the file again to see its template" })
          case "github": {
            const entry = yield* gallery.entry(ref.repository, ref.path)
            if (entry !== null) return yield* galleryPreview(me, entry)
            const folder = yield* githubFolder(me, { repository: ref.repository }, ref.path, ref.repository)
            const found = yield* githubPreview(me, folder)
            if (found === null) return yield* unusable(folder.read.findings)
            return found
          }
        }
      })

      const resolveGithub = Effect.fn("TemplateService.resolveGithub")(function* (me: PersonId, link: string) {
        const parsed = parseGithubLink(link)
        if (parsed === null)
          return yield* new Invalid({ message: "That isn't a link to a GitHub repository or a folder in one" })
        const answer = yield* fromGithub(me, { repository: parsed.repository }, { tree: parsed.tree })
        if (answer._tag === "choices") return { template: null, choices: answer.choices, findings: [] }
        const template = yield* githubPreview(me, answer)
        return { template, choices: [], findings: answer.read.findings }
      })

      const importFile = Effect.fn("TemplateService.importFile")(function* (
        me: PersonId,
        input: { readonly text?: string; readonly files?: ReadonlyArray<ImportFile> },
      ) {
        if ((input.text === undefined) === (input.files === undefined))
          return yield* new Invalid({ message: "Send a file's text, or a folder's files" })
        yield* admit(imports, me)
        const size = (input.files ?? []).reduce((n, { text, base64 }) => n + (text ?? base64 ?? "").length, 0)
        if (size > MAX_TEMPLATE_TEXT)
          return yield* new Invalid({ message: "The folder is larger than a template may be" })
        const files: Array<TemplateFile> = []
        for (const { path, text, base64 } of input.files ?? []) {
          const bytes = base64 === undefined ? null : Result.getOrNull(Base64.decode(base64))
          if (text !== undefined) files.push({ path, text })
          else if (bytes !== null) files.push({ path, bytes })
          else return yield* new Invalid({ message: "One of the files has no content" })
        }
        const read = importTemplate(input.text ?? files)
        if (read.package === null || read.digest === null || hasErrors(read.findings))
          return { template: null, findings: read.findings }
        const source: TemplateOriginRow = {
          ref: { _tag: "file" },
          name: read.package.name,
          version: null,
          commit: null,
          digest: read.digest,
          repositoryId: null,
          ownerId: null,
        }
        const found = { source, package: read.package }
        yield* remember(me, found)
        const blocked = blockOf(yield* loadBlocklist(sql).pipe(Effect.orDie), source)
        const about = { status: status("file", { checked: false, listed: false, blocked }), url: null, stars: null }
        return { template: preview(found, { ...about, updatedAt: null }, read.findings), findings: read.findings }
      })

      /** Refuses what was taken down since it was shown. */
      const usable = Effect.fnUntraced(function* (found: FoundTemplate) {
        if (blockOf(yield* loadBlocklist(sql).pipe(Effect.orDie), found.source) !== null)
          return yield* new Invalid({ message: "This template was taken down, so no Bot can be made from it" })
        return found
      })

      const exact = Effect.fn("TemplateService.exact")(function* (me: PersonId, ref: TemplateRef, digest: string) {
        if (ref._tag === "server") {
          const { source, package: pkg } = yield* serverTemplate(ref.id, digest)
          return yield* usable({ source, package: pkg })
        }
        if (ref._tag === "nawah") {
          const template = NAWAH_TEMPLATES.find((t) => t.id === ref.id)
          if (template?.digest !== digest) return yield* CHANGED
          return yield* usable({ source: nawahSource(template), package: template.package })
        }
        const key = JSON.stringify(ref)
        const find = remembered(me, digest).pipe(
          Effect.map((all) => all.find(({ source }) => JSON.stringify(source.ref) === key)),
        )
        let found = yield* find
        if (!found && ref._tag === "github") {
          // Shown more than a day ago: it is still the same if its digest is.
          yield* get(me, ref)
          found = yield* find
        }
        if (!found) return yield* CHANGED
        return yield* usable(found)
      })

      const sameTemplate = (a: TemplateOriginRow, b: TemplateOriginRow) => {
        if (a.ref._tag !== "github" || b.ref._tag !== "github") return JSON.stringify(a.ref) === JSON.stringify(b.ref)
        if (a.ref.path !== b.ref.path) return false
        // By number where there is one: the repository may have a new name, and another one its old name.
        return a.repositoryId !== null || b.repositoryId !== null
          ? a.repositoryId === b.repositoryId
          : a.ref.repository.toLowerCase() === b.ref.repository.toLowerCase()
      }

      const latest = Effect.fn("TemplateService.latest")(function* (me: PersonId, source: TemplateOriginRow) {
        const { ref } = source
        const find = Effect.gen(function* () {
          if (ref._tag === "file") return null
          if (ref._tag !== "github") return yield* get(me, ref)
          const all = yield* gallery.state
          const entry =
            typeof all === "string" ? undefined : all.templates.find((e) => sameTemplate(source, entrySource(e)))
          if (entry) return entry.digest === source.digest ? null : yield* galleryPreview(me, entry)
          // One converted from another catalogue isn't a template where it came from.
          if (source.repositoryId === null) return null
          return yield* githubPreview(
            me,
            yield* githubFolder(me, { repositoryId: source.repositoryId }, ref.path, ref.repository),
          )
        }).pipe(Effect.catchTag("NotFound", () => Effect.succeed(null)))
        const found = yield* find
        return found === null || found.status.blocked !== null || found.digest === source.digest ? null : found
      })

      const shown = Effect.fn("TemplateService.shown")(function* (
        me: PersonId,
        source: TemplateOriginRow,
        digest: string,
      ) {
        if (source.ref._tag !== "github") return yield* exact(me, source.ref, digest)
        const found = (yield* remembered(me, digest)).find((one) => sameTemplate(one.source, source))
        if (!found) return yield* CHANGED
        return yield* usable(found)
      })

      const list: TemplateService["Service"]["list"] = Effect.fn("TemplateService.list")(function* (me, query) {
        const { tab } = query
        const blocklist = yield* loadBlocklist(sql).pipe(Effect.orDie)
        const admin = yield* canUnlist(workspace, settings, me)
        const all = yield* gallery.state
        const has = (...tabs: ReadonlyArray<TemplateTab>) => tabs.includes(tab)

        const nawah = NAWAH_TEMPLATES.map((template): TemplateListing => {
          const { name, description, category, author, license } = template.package
          return {
            ref: { _tag: "nawah", id: template.id },
            digest: template.digest,
            status: status("nawah", {
              checked: true,
              listed: true,
              blocked: blockOf(blocklist, nawahSource(template)),
            }),
            url: null,
            stars: null,
            updatedAt: null,
            ...{ name, description, category, author, license },
            warnings: 0,
          }
        })
        const server = has("all", "server", "mine")
          ? (yield* serverRows(
              tab === "mine" ? sql`t.author_id = ${me}` : sql`t.listed AND NOT ${isDelisted(sql)}`,
            )).map((row): TemplateListing => ({
              ref: { _tag: "server", id: row.id },
              digest: row.digest,
              status: serverStatus(me, admin, row, blockOf(blocklist, serverSource(row))),
              url: null,
              stars: null,
              updatedAt: row.updatedAt,
              name: row.name,
              description: row.description,
              category: row.category,
              author:
                row.packageAuthor === null
                  ? { name: row.authorName }
                  : { name: row.packageAuthor, ...(row.packageAuthorUrl ? { url: row.packageAuthorUrl } : {}) },
              license: row.license,
              warnings: row.warnings,
            }))
          : []
        // Nawah's own come with the server; the index only adds the ones this version doesn't have.
        const builtIn = new Set(NAWAH_TEMPLATES.map((t) => t.package.name))
        const community = (typeof all === "string" ? [] : all.templates)
          .filter((entry) => entry.source !== "nawah" || !builtIn.has(entry.name))
          .map((entry): TemplateListing => {
            const { digest, url, stars, updatedAt, name, description, category, author, license } = entry
            return {
              ref: { _tag: "github", repository: entry.repository, path: entry.path },
              status: status(entry.source, {
                checked: true,
                listed: true,
                blocked: blockOf(blocklist, entrySource(entry)),
              }),
              ...{ digest, url, stars, updatedAt, name, description, category, author, license },
              warnings: entry.warnings.length,
            }
          })

        const found = [
          ...(has("all", "nawah") ? nawah : []),
          ...server,
          ...community.filter((t) => (t.status.origin === "nawah" ? has("all", "nawah") : has("all", "community"))),
        ].filter((t) => tab === "mine" || t.status.blocked === null)
        return {
          ...browseTemplates(found, query),
          community:
            typeof all === "string" ? { state: all, updatedAt: null } : { state: "on" as const, updatedAt: all.readAt },
        }
      })

      return TemplateService.of({ list, get, resolveGithub, importFile, exact, latest, shown })
    }),
  )
}

const CHANGED = new Invalid({ message: "The template has changed since you looked at it. Look at it again." })

const unusable = (findings: ReadonlyArray<TemplateFinding>) =>
  new Invalid({
    message: `This template can't be used: ${findings.find((f) => f.level === "error")?.message ?? "it has errors"}`,
  })

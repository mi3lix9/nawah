import {
  CAPABILITY_BOT_RECIPES,
  CAPABILITY_BOT_SKILLS,
  CAPABILITY_SKILLS,
  Forbidden,
  Invalid,
  NotFound,
  RateLimited,
  Unauthenticated,
  type Connector,
  type ConnectorId,
  type ConnectorLink,
  type BotSkill,
  type CommandResult,
  type ModelSelection,
  type PersonId,
  type T3Model,
  type T3Project,
  type T3ProjectId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ServerConfig } from "../config/ServerConfig.ts"
import { asPerson, newId, now, randomToken, sha256 } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { ConnectorRegistry } from "./ConnectorRegistry.ts"

export const LINK_TTL_MS = 10 * 60_000
export const LINKS_PER_HOUR = 5
const HOUR_MS = 3_600_000
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

/** `XXXX-XXXX-XXXX`: 60 bits, no look-alike characters. */
const newCode = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]!)
  return [0, 4, 8].map((i) => chars.slice(i, i + 4).join("")).join("-")
}
const normalizeCode = (code: string) => code.trim().toUpperCase()

interface ConnectorRow {
  readonly id: string
  readonly ownerId: string
  readonly name: string
  readonly t3Version: string
  readonly lastSeenAt: number | null
  readonly capabilities: ReadonlyArray<string>
  readonly createdAt: number
}

export class ConnectorService extends Context.Service<
  ConnectorService,
  {
    /** A one-use code valid 10 minutes. At most 5 per hour per person. */
    createLink(me: PersonId): Effect.Effect<ConnectorLink, RateLimited>
    /** Trades a code for a connector token. Unknown, used and expired codes fail the same way. */
    claim(
      code: string,
      machineName: string,
    ): Effect.Effect<{ connectorId: ConnectorId; token: string }, Unauthenticated>
    list(me: PersonId): Effect.Effect<Array<Connector>>
    /** Owner only. Kills the token and the live session. */
    revoke(me: PersonId, connectorId: ConnectorId): Effect.Effect<void, NotFound | Forbidden>
    /** Owner only; asks T3 on that computer, live. */
    projects(me: PersonId, connectorId: ConnectorId): Effect.Effect<Array<T3Project>, NotFound | Forbidden | Invalid>
    /** Owner only; the models that machine's T3 offers, live. */
    models(me: PersonId, connectorId: ConnectorId): Effect.Effect<Array<T3Model>, NotFound | Forbidden | Invalid>
    /**
     * The name of the project a Bot is to work in on that computer, live: the client can't invent one. null for the
     * Bot's own folder, which needs `CAPABILITY_BOT_RECIPES`. Owner only.
     */
    projectName(
      me: PersonId,
      connectorId: ConnectorId,
      projectId: T3ProjectId | null,
    ): Effect.Effect<string | null, NotFound | Forbidden | Invalid>
    /**
     * A project's skills on that computer, live; the caller checks who may ask. Empty when it is offline, doesn't
     * answer, or is too old to list them (no `CAPABILITY_SKILLS`).
     */
    skills(
      connectorId: ConnectorId,
      projectId: T3ProjectId | null,
      botHandle: string,
      model: ModelSelection | null,
    ): Effect.Effect<Array<BotSkill>>
    /** Can a Bot with a template's skills work there? They are files, so it needs its own folder. Owner only. */
    requireSkills(
      me: PersonId,
      connectorId: ConnectorId,
      projectId: T3ProjectId | null,
    ): Effect.Effect<void, NotFound | Forbidden | Invalid>
    /** Can this computer be asked for its skills' files now? The caller checks who may ask. */
    skillsState(connectorId: ConnectorId): Effect.Effect<"ready" | "offline" | "outdated">
    /** The files of one skill, live, for its owner to share; Invalid with the computer's reason. The caller checks who may ask. */
    readSkill(
      connectorId: ConnectorId,
      projectId: T3ProjectId | null,
      botHandle: string,
      model: ModelSelection | null,
      name: string,
    ): Effect.Effect<NonNullable<CommandResult["skillFiles"]>, Invalid>
    /** Closes the sockets of a person's computers, who left the workspace. Nothing is revoked: they work again when the person is back. */
    disconnectAll(ownerId: PersonId): Effect.Effect<void>
    /**
     * The connector behind a token, revoked ones included, so `hello` can answer `ConnectorRevoked`. Unauthenticated
     * while its owner is out of the workspace (never "revoked": the computer would forget its token).
     */
    authenticate(
      token: string,
    ): Effect.Effect<{ connectorId: ConnectorId; ownerId: PersonId; revoked: boolean }, Unauthenticated>
    /** Read live: a token that was fine at upgrade may have been revoked since. */
    isRevoked(connectorId: ConnectorId): Effect.Effect<boolean>
    hello(
      connectorId: ConnectorId,
      machineName: string,
      t3Version: string,
      capabilities?: ReadonlyArray<string>,
    ): Effect.Effect<void>
  }
>()("@nawah/server/connectors/ConnectorService") {
  static readonly layer = Layer.effect(
    ConnectorService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const registry = yield* ConnectorRegistry
      const { publicUrl } = yield* ServerConfig

      const createLink = Effect.fn("ConnectorService.createLink")(function* (me: PersonId) {
        const t = yield* now
        const code = newCode()
        const expiresAt = t + LINK_TTL_MS
        // The owner's lock makes count-then-insert atomic: concurrent calls can't all see room.
        const retryAfterMs = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`SELECT pg_advisory_xact_lock(hashtext(${`connector_links:${me}`}))`
              const recent = yield* sql<{ createdAt: number }>`
                SELECT created_at FROM connector_links WHERE owner_id = ${me} AND created_at > ${t - HOUR_MS}
                ORDER BY created_at ASC LIMIT ${LINKS_PER_HOUR}`
              if (recent.length >= LINKS_PER_HOUR) return Math.max(0, recent[0]!.createdAt + HOUR_MS - t)
              yield* sql`INSERT INTO connector_links (code_hash, owner_id, expires_at, created_at)
                         VALUES (${sha256(code)}, ${me}, ${expiresAt}, ${t})`
              return null
            }),
          )
          .pipe(Effect.orDie)
        if (retryAfterMs !== null) return yield* new RateLimited({ retryAfterMs })
        return { code, command: `bun packages/connector/src/bin.ts connect ${publicUrl} ${code}`, expiresAt }
      })

      const claim = Effect.fn("ConnectorService.claim")(function* (code: string, machineName: string) {
        const t = yield* now
        // One transaction: a failed insert gives the code back instead of burning it.
        const claimed = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // Of two racing claims exactly one sees `used_at IS NULL`.
              const [link] = yield* sql<{ ownerId: string }>`
                UPDATE connector_links SET used_at = ${t}
                WHERE code_hash = ${sha256(normalizeCode(code))} AND used_at IS NULL AND expires_at > ${t}
                  AND ${workspace.isMember(sql`connector_links.owner_id`)}
                RETURNING owner_id`
              if (!link) return null
              const connectorId = newId("k") as ConnectorId
              const token = randomToken()
              yield* sql`INSERT INTO connectors (id, owner_id, name, token_hash, created_at)
                         VALUES (${connectorId}, ${link.ownerId}, ${machineName.slice(0, 100)}, ${sha256(token)}, ${t})`
              return { connectorId, token }
            }),
          )
          .pipe(Effect.orDie)
        if (!claimed) return yield* new Unauthenticated({})
        return claimed
      })

      const list = Effect.fn("ConnectorService.list")(function* (me: PersonId) {
        const rows = yield* sql<ConnectorRow>`
          SELECT id, owner_id, name, t3_version, last_seen_at, capabilities, created_at FROM connectors
          WHERE owner_id = ${me} AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 100`.pipe(Effect.orDie)
        return yield* Effect.forEach(rows, (r) =>
          registry.isOnline(r.id as ConnectorId).pipe(
            Effect.map((online): Connector => ({
              id: r.id as ConnectorId,
              ownerId: asPerson(r.ownerId),
              name: r.name,
              t3Version: r.t3Version,
              online,
              lastSeenAt: r.lastSeenAt,
              capabilities: r.capabilities,
              createdAt: r.createdAt,
            })),
          ),
        )
      })

      /** NotFound if it doesn't exist or was revoked, Forbidden if it is someone else's. */
      const requireOwned = Effect.fnUntraced(function* (me: PersonId, connectorId: ConnectorId) {
        const [row] = yield* sql<{ ownerId: string; revokedAt: number | null; capabilities: ReadonlyArray<string> }>`
          SELECT owner_id, revoked_at, capabilities FROM connectors WHERE id = ${connectorId}`.pipe(Effect.orDie)
        if (!row || row.revokedAt !== null) return yield* new NotFound({ what: "connector", id: connectorId })
        if (row.ownerId !== me) return yield* new Forbidden({ message: "This computer isn't yours" })
        return row
      })

      const revoke = Effect.fn("ConnectorService.revoke")(function* (me: PersonId, connectorId: ConnectorId) {
        yield* requireOwned(me, connectorId)
        const t = yield* now
        yield* sql`UPDATE connectors SET revoked_at = ${t} WHERE id = ${connectorId}`.pipe(Effect.orDie)
        yield* registry.revoke(connectorId)
      })

      /** Owner check, then one live command to that machine. */
      const ask = Effect.fnUntraced(function* (
        me: PersonId,
        connectorId: ConnectorId,
        tag: "ListProjects" | "ListModels",
      ) {
        yield* requireOwned(me, connectorId)
        return yield* registry
          .send(connectorId, (commandId) => ({ _tag: tag, commandId }), "15 seconds")
          .pipe(
            Effect.catchTags({
              ConnectorOffline: () => Effect.fail(new Invalid({ message: "Your computer is offline" })),
              CommandTimeout: () => Effect.fail(new Invalid({ message: "Your computer didn't answer" })),
            }),
          )
      })

      const projects = Effect.fn("ConnectorService.projects")(function* (me: PersonId, connectorId: ConnectorId) {
        const result = yield* ask(me, connectorId, "ListProjects")
        if (!result.ok) return yield* new Invalid({ message: result.error ?? "T3 couldn't list its projects" })
        return [...(result.projects ?? [])]
      })

      const models = Effect.fn("ConnectorService.models")(function* (me: PersonId, connectorId: ConnectorId) {
        const result = yield* ask(me, connectorId, "ListModels")
        if (!result.ok) return yield* new Invalid({ message: result.error ?? "T3 couldn't list its models" })
        return [...(result.models ?? [])]
      })

      const projectName = Effect.fn("ConnectorService.projectName")(function* (
        me: PersonId,
        connectorId: ConnectorId,
        projectId: T3ProjectId | null,
      ) {
        if (projectId === null) {
          const { capabilities } = yield* requireOwned(me, connectorId)
          if (!capabilities.includes(CAPABILITY_BOT_RECIPES))
            return yield* new Invalid({ message: "Update nawah-connector on this computer" })
          return null
        }
        const project = (yield* projects(me, connectorId)).find((p) => p.id === projectId)
        if (!project) return yield* new NotFound({ what: "project", id: projectId })
        return project.name
      })

      const skills = Effect.fn("ConnectorService.skills")(
        function* (
          connectorId: ConnectorId,
          projectId: T3ProjectId | null,
          botHandle: string,
          model: ModelSelection | null,
        ) {
          const [row] = yield* sql<{ capabilities: ReadonlyArray<string> }>`
            SELECT capabilities FROM connectors WHERE id = ${connectorId} AND revoked_at IS NULL`
          if (!row?.capabilities.includes(CAPABILITY_SKILLS)) return []
          const result = yield* registry.send(
            connectorId,
            (commandId) => ({ _tag: "ListSkills", commandId, projectId, botHandle, model }),
            "15 seconds",
          )
          return result.ok ? [...(result.skills ?? [])] : []
        },
        Effect.catchCause(() => Effect.succeed([] as Array<BotSkill>)),
      )

      const requireSkills = Effect.fn("ConnectorService.requireSkills")(function* (
        me: PersonId,
        connectorId: ConnectorId,
        projectId: T3ProjectId | null,
      ) {
        const { capabilities } = yield* requireOwned(me, connectorId)
        if (projectId !== null)
          return yield* new Invalid({ message: "This template has skills, so its Bot needs its own folder" })
        if (!capabilities.includes(CAPABILITY_BOT_SKILLS))
          return yield* new Invalid({
            message: "This template has skills: update nawah-connector on this computer to use it",
          })
      })

      const skillsState = Effect.fn("ConnectorService.skillsState")(function* (connectorId: ConnectorId) {
        const [row] = yield* sql<{ capabilities: ReadonlyArray<string> }>`
          SELECT capabilities FROM connectors WHERE id = ${connectorId} AND revoked_at IS NULL`.pipe(Effect.orDie)
        if (!row || !(yield* registry.isOnline(connectorId))) return "offline" as const
        return row.capabilities.includes(CAPABILITY_BOT_SKILLS) ? ("ready" as const) : ("outdated" as const)
      })

      const readSkill = Effect.fn("ConnectorService.readSkill")(function* (
        connectorId: ConnectorId,
        projectId: T3ProjectId | null,
        botHandle: string,
        model: ModelSelection | null,
        name: string,
      ) {
        const state = yield* skillsState(connectorId)
        if (state !== "ready")
          return yield* new Invalid({
            message:
              state === "offline"
                ? "Your computer is offline"
                : "Update nawah-connector on this computer to share skills",
          })
        const result = yield* registry
          .send(
            connectorId,
            (commandId) => ({ _tag: "ReadSkill", commandId, projectId, botHandle, model, name }),
            "20 seconds",
          )
          .pipe(Effect.mapError(() => new Invalid({ message: "Your computer didn't answer" })))
        if (!result.ok || !result.skillFiles)
          return yield* new Invalid({ message: (result.error ?? "The skill can't be read").slice(0, 300) })
        return result.skillFiles
      })
      const disconnectAll = Effect.fn("ConnectorService.disconnectAll")(function* (ownerId: PersonId) {
        const rows = yield* sql<{ id: ConnectorId }>`SELECT id FROM connectors WHERE owner_id = ${ownerId}`
        yield* Effect.forEach(rows, (r) => registry.disconnect(r.id), { discard: true })
      }, Effect.orDie)

      const authenticate = Effect.fn("ConnectorService.authenticate")(function* (token: string) {
        const [row] = yield* sql<{ id: string; ownerId: string; revokedAt: number | null }>`
          SELECT id, owner_id, revoked_at FROM connectors
          WHERE token_hash = ${sha256(token)} AND ${workspace.isMember(sql`connectors.owner_id`)}`.pipe(Effect.orDie)
        if (!row) return yield* new Unauthenticated({})
        return { connectorId: row.id as ConnectorId, ownerId: asPerson(row.ownerId), revoked: row.revokedAt !== null }
      })

      const isRevoked = (connectorId: ConnectorId) =>
        sql<{ revokedAt: number | null }>`SELECT revoked_at FROM connectors WHERE id = ${connectorId}`.pipe(
          Effect.map(([row]) => !row || row.revokedAt !== null),
          Effect.orDie,
        )

      const hello = (
        connectorId: ConnectorId,
        machineName: string,
        t3Version: string,
        capabilities: ReadonlyArray<string> = [],
      ) =>
        now.pipe(
          Effect.flatMap(
            (
              t,
            ) => sql`UPDATE connectors SET name = ${machineName.slice(0, 100)}, t3_version = ${t3Version.slice(0, 50)},
                       capabilities = ${JSON.stringify(capabilities.slice(0, 20).map((c) => c.slice(0, 50)))}::jsonb,
                       last_seen_at = ${t} WHERE id = ${connectorId}`,
          ),
          Effect.asVoid,
          Effect.orDie,
        )

      return ConnectorService.of({
        createLink,
        claim,
        list,
        revoke,
        projects,
        models,
        projectName,
        skills,
        requireSkills,
        skillsState,
        readSkill,
        disconnectAll,
        authenticate,
        isRevoked,
        hello,
      })
    }),
  )
}

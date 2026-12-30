import { bitOf, Forbidden, type GroupId, known, type MyServer, type PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient, type Statement } from "effect/sql"
import { BadSetting, OwnerSettingsRef } from "../config/ownerSettings.ts"
import { now, randomToken, sha256 } from "../util.ts"

/**
 * The server as a whole (specs/server-owner/SPEC.md): who owns it, which Group is the workspace's main one, who
 * may come in and who may make Groups and Bots. Needs only the database, so every service can ask it. On an open
 * server only who is banned is kept out, and `homeGroupId` is null.
 */
export class Workspace extends Context.Service<
  Workspace,
  {
    /** The workspace's Group; null on an open server and before setup. */
    readonly homeGroupId: Effect.Effect<GroupId | null>
    /** Groups besides the main one may be here: an open server, or a workspace that allows them. */
    readonly otherGroups: boolean
    /** The server's owner: in a workspace, its Group's owner; else who used the setup code. */
    readonly ownerId: Effect.Effect<PersonId | null>
    /** The server needs an owner and has none: the setup code works once. */
    readonly needsSetup: Effect.Effect<boolean>
    /** True when `code` is the setup code and the server still needs an owner. */
    checkSetupCode(code: string): Effect.Effect<boolean>
    /**
     * Records the owner and (in a workspace) its Group. False when someone else was first. Call it in the transaction
     * that makes the account and the Group: a lost race then rolls both back.
     */
    claim(ownerId: PersonId, homeGroupId: GroupId | null): Effect.Effect<boolean>
    /** May this person use the server? Nobody who is banned; in a workspace, a member of its Group. */
    allowed(personId: PersonId): Effect.Effect<boolean>
    /** `allowed`, and not suspended: may they do more than read, and may their Bots work (specs/safety/REPORTS.md §5)? */
    acts(personId: PersonId): Effect.Effect<boolean>
    /** Before anything a suspended person may not do. */
    requireActs(personId: PersonId): Effect.Effect<void, Forbidden>
    /**
     * Those of `ids` who may use the server, and stay so until the caller's transaction ends: leaving the workspace
     * waits for it. Ask before locking another Group (`lockGroups` in groups/membership.ts).
     */
    hold(ids: ReadonlyArray<PersonId>): Effect.Effect<ReadonlySet<PersonId>>
    /** The owner, and in a workspace whoever holds Administrator in its Group. */
    isAdmin(personId: PersonId): Effect.Effect<boolean>
    /** All of `MyServer` but what I agreed to, which `Policies` knows. */
    mine(personId: PersonId): Effect.Effect<Omit<MyServer, "agreed">>
    /**
     * A Group that people may see here: every Group that isn't deleted, and in a workspace without other Groups
     * (`NAWAH_CREATE_GROUPS=off`) only the main one. Being in it is checked elsewhere.
     */
    shows(groupId: string): Effect.Effect<boolean>
    // The same questions as SQL conditions, for a query to ask about every row at once. Those about people leave out who is banned.
    // Each argument is an SQL expression: sql`${id}`, or a column with its table's name (a bare `owner_id` would be
    // read as `server_state`'s own).
    /** `shows` for a Group id; a null one (a Chat's) is shown. */
    groupShown(groupId: Statement.Fragment): Statement.Fragment
    /** `groupShown` for the Group of a conversation. */
    conversationShown(conversationId: Statement.Fragment): Statement.Fragment
    /** `allowed` for a person id. */
    isMember(personId: Statement.Fragment): Statement.Fragment
    /** `acts` for a person id, at `t`. */
    mayAct(personId: Statement.Fragment, t: number): Statement.Fragment
    /** Both are in the workspace, so each counts as the other's contact; never on an open server. */
    coworkers(a: Statement.Fragment, b: Statement.Fragment): Statement.Fragment
  }
>()("@nawah/server/workspace/Workspace") {
  static readonly layer = Layer.effect(
    Workspace,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { rules, homeGroupId: configured, setupCode, policies } = yield* OwnerSettingsRef
      const workspace = rules.mode === "workspace"
      /** Only the main Group is there. */
      const alone = workspace && rules.createGroups === "off"
      /** An open server needs an owner only when a rule names one, or when whoever runs it chose a setup code or has policies. */
      const wantsOwner =
        workspace ||
        rules.createGroups === "owner" ||
        rules.createBots === "admins" ||
        setupCode !== null ||
        // Its policies promise that somebody reads reports.
        policies !== null
      const code = setupCode ?? randomToken().slice(0, 12)

      const state = sql<{
        ownerId: PersonId | null
        homeGroupId: GroupId | null
      }>`SELECT owner_id, home_group_id FROM server_state`.pipe(
        Effect.map((r) => r[0]!),
        Effect.orDie,
      )

      // Turning the workspace on for a server in use: the named Group, the one it had before, or its only Group.
      if (workspace) {
        const groups = yield* sql<{
          id: GroupId
          name: string
        }>`SELECT id, name FROM groups WHERE id NOT IN (SELECT deleted_group_id FROM deleted_groups)
           ORDER BY created_at LIMIT 20`.pipe(Effect.orDie)
        const saved = (yield* state).homeGroupId
        let home: GroupId | null = saved
        if (configured !== null) {
          const [found] = yield* sql`SELECT 1 FROM groups WHERE id = ${configured}`.pipe(Effect.orDie)
          if (!found) return yield* new BadSetting({ message: `NAWAH_HOME_GROUP: no Group has the id "${configured}"` })
          home = configured
        } else if (saved === null && groups.length === 1) home = groups[0]!.id
        else if (saved === null && groups.length > 1)
          return yield* new BadSetting({
            message: `This server has several Groups. Set NAWAH_HOME_GROUP to the one that is the workspace: ${groups
              .map((g) => `${g.id} (${g.name})`)
              .join(", ")}`,
          })
        // Its members are parked (groups/GroupDeletion.ts): nobody could sign in.
        const [deleted] = yield* sql`SELECT 1 FROM deleted_groups WHERE deleted_group_id = ${home}`.pipe(Effect.orDie)
        if (deleted)
          return yield* new BadSetting({
            message: `NAWAH_HOME_GROUP: the Group "${home}" was deleted. Its owner can bring it back while the server is open, or name another one`,
          })
        if (home !== saved) yield* sql`UPDATE server_state SET home_group_id = ${home}`.pipe(Effect.orDie)
      }

      const homeGroupId = workspace ? Effect.map(state, (s) => s.homeGroupId) : Effect.succeed(null)

      const ownerId = Effect.gen(function* () {
        const s = yield* state
        if (!workspace) return s.ownerId
        if (s.homeGroupId === null) return null
        const [g] = yield* sql<{
          ownerId: PersonId
        }>`SELECT owner_id FROM groups WHERE id = ${s.homeGroupId}`.pipe(Effect.orDie)
        return g?.ownerId ?? null
      })

      const needsSetup = wantsOwner ? Effect.map(ownerId, (o) => o === null) : Effect.succeed(false)

      if (yield* needsSetup)
        yield* Effect.logInfo(
          setupCode === null
            ? `This server has no owner yet. Sign up with this setup code to own it: ${code}`
            : "This server has no owner yet. Sign up with your NAWAH_SETUP_CODE to own it.",
        )

      const checkSetupCode = Effect.fn("Workspace.checkSetupCode")(function* (given: string) {
        return sha256(given.trim()) === sha256(code) && (yield* needsSetup)
      })

      const claim = Effect.fn("Workspace.claim")(function* (owner: PersonId, home: GroupId | null) {
        const rows = yield* (
          workspace
            ? sql`UPDATE server_state SET owner_id = ${owner}, home_group_id = ${home} WHERE home_group_id IS NULL RETURNING 1 AS ok`
            : sql`UPDATE server_state SET owner_id = ${owner} WHERE owner_id IS NULL RETURNING 1 AS ok`
        ).pipe(Effect.orDie)
        return rows.length > 0
      })

      const groupShown = (groupId: Statement.Fragment) =>
        alone
          ? sql`(${groupId} IS NULL OR ${groupId} = (SELECT home_group_id FROM server_state))`
          : sql`NOT EXISTS (SELECT 1 FROM deleted_groups WHERE deleted_group_id = ${groupId})`

      const conversationShown = (conversationId: Statement.Fragment) =>
        alone
          ? sql`EXISTS (SELECT 1 FROM conversations shown WHERE shown.id = ${conversationId} AND ${groupShown(sql`shown.group_id`)})`
          : sql`NOT EXISTS (SELECT 1 FROM deleted_groups JOIN conversations shown ON shown.group_id = deleted_group_id
                            WHERE shown.id = ${conversationId})`

      const isMember = (personId: Statement.Fragment) => {
        const notBanned = sql`NOT EXISTS (SELECT 1 FROM sanctions sa WHERE sa.person_id = ${personId} AND sa.kind = 'banned')`
        return workspace
          ? sql`(${notBanned} AND EXISTS (SELECT 1 FROM server_state st JOIN group_members wm ON wm.group_id = st.home_group_id
                        WHERE wm.member_id = ${personId}))`
          : notBanned
      }
      const mayAct = (personId: Statement.Fragment, t: number) =>
        sql`(${isMember(personId)} AND NOT EXISTS (SELECT 1 FROM sanctions sa WHERE sa.person_id = ${personId} AND sa.until > ${t}))`

      const coworkers = (a: Statement.Fragment, b: Statement.Fragment) =>
        workspace ? sql`(${isMember(a)} AND ${isMember(b)})` : sql`FALSE`

      const allowed = Effect.fn("Workspace.allowed")(function* (personId: PersonId) {
        const rows = yield* sql`SELECT 1 WHERE ${isMember(sql`${personId}`)}`.pipe(Effect.orDie)
        return rows.length > 0
      })

      const acts = Effect.fn("Workspace.acts")(function* (personId: PersonId) {
        const rows = yield* sql`SELECT 1 WHERE ${mayAct(sql`${personId}`, yield* now)}`.pipe(Effect.orDie)
        return rows.length > 0
      })
      const requireActs = Effect.fn("Workspace.requireActs")(function* (personId: PersonId) {
        if (!(yield* acts(personId))) return yield* new Forbidden(known("suspended"))
      })

      const hold = Effect.fn("Workspace.hold")(function* (ids: ReadonlyArray<PersonId>) {
        if (!workspace || ids.length === 0) return new Set(ids)
        const rows = yield* sql<{ memberId: PersonId }>`
          SELECT wm.member_id FROM group_members wm JOIN server_state st ON st.home_group_id = wm.group_id
          WHERE ${sql.in("wm.member_id", ids)} ORDER BY wm.member_id FOR KEY SHARE OF wm`.pipe(Effect.orDie)
        return new Set(rows.map((r) => r.memberId))
      })

      const isAdmin = Effect.fn("Workspace.isAdmin")(function* (personId: PersonId) {
        if ((yield* ownerId) === personId) return true
        if (!workspace) return false
        const admin = bitOf("Administrator").toString()
        const rows = yield* sql`
          SELECT 1 FROM server_state s
          JOIN group_members m ON m.group_id = s.home_group_id AND m.member_id = ${personId}
          JOIN group_roles r ON r.group_id = m.group_id AND (r.permissions & ${admin}::bigint) <> 0
          WHERE r.everyone OR EXISTS (SELECT 1 FROM group_member_roles mr
            WHERE mr.group_id = m.group_id AND mr.member_id = m.member_id AND mr.role_id = r.id)
          LIMIT 1`.pipe(Effect.orDie)
        return rows.length > 0
      })

      const mine = Effect.fn("Workspace.mine")(function* (personId: PersonId) {
        const owner = (yield* ownerId) === personId
        const admin = yield* isAdmin(personId)
        return {
          owner,
          admin,
          canCreateGroups:
            rules.createGroups === "everyone" ||
            (rules.createGroups === "owner" && (owner || (rules.adminsCreateGroups && admin))),
          canCreateBots: rules.createBots === "everyone" || (rules.createBots === "admins" && admin),
          homeGroupId: yield* homeGroupId,
        }
      })

      const shows = Effect.fn("Workspace.shows")(function* (groupId: string) {
        // Null in a workspace that isn't set up yet, which shows none.
        const [row] = yield* sql<{ shown: boolean | null }>`
          SELECT ${groupShown(sql`${groupId}::text`)} AS shown`.pipe(Effect.orDie)
        return row!.shown === true
      })

      return Workspace.of({
        homeGroupId,
        otherGroups: !alone,
        ownerId,
        needsSetup,
        checkSetupCode,
        claim,
        allowed,
        acts,
        requireActs,
        hold,
        isAdmin,
        mine,
        shows,
        groupShown,
        conversationShown,
        isMember,
        mayAct,
        coworkers,
      })
    }),
  )
}

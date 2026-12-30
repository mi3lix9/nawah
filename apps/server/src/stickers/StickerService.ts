import {
  bitOf,
  Forbidden,
  type GroupId,
  Invalid,
  MAX_PACK_STICKERS,
  MAX_PACKS,
  MAX_SAVED_STICKERS,
  MAX_STICKER_BYTES,
  MAX_STICKER_SOUND_BYTES,
  MAX_STICKER_SOUND_MS,
  type MediaId,
  NotFound,
  type PersonId,
  type RoleId,
  type Sticker,
  STICKER_SOUND_TYPES,
  STICKER_TYPES,
  type StickerCopies,
  type StickerDraft,
  type StickerId,
  type StickerLibrary,
  type StickerPack,
  type StickerPackId,
  type StickerPackShare,
} from "@nawah/contracts"
import { Context, Effect, Layer, Option, PubSub, Queue, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { MediaStore } from "../media/MediaStore.ts"
import { holdMedia, trashUnusedMedia } from "../media/trash.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
import { onlyEvidence } from "../reports/files.ts"
import { asPerson, dedupe, newId, now } from "../util.ts"
import { checkStickerFile } from "./file.ts"
import {
  loadStickers,
  NOT_VISIBLE,
  packLive,
  STICKER_COLUMNS,
  type StickerRow,
  toSticker,
  visibleStickers,
} from "./shared.ts"

interface PackRow {
  readonly id: string
  readonly name: string
  readonly ownerId: string | null
  readonly groupId: string | null
  readonly share: StickerPackShare
  readonly createdAt: number
}
const PACK_COLUMNS = "p.id, p.name, p.owner_id, p.group_id, p.share, p.created_at"

/** The bits that let a member edit a Group's packs. */
const EDIT_BITS = (bitOf("Administrator") | bitOf("ManageStickers")).toString()

/** A shared pack's people hear once it has been quiet this long, so a multi-file upload is one change to them… */
const QUIET = "2 seconds"
/** …and after this many rounds of that at the latest. */
const MAX_ROUNDS = 5
/** They ask for their libraries when told, so a large Group is told this many at a time, with a pause between. */
const TELL_CHUNK = 100
const TELL_PAUSE = "100 millis"

const packFull = new Invalid({ message: `A pack holds at most ${MAX_PACK_STICKERS} stickers` })
const tooManyPacks = new Invalid({ message: `You can have at most ${MAX_PACKS} packs` })
const cantEdit = new Forbidden({ message: "You can't edit this pack" })

/** Sticker packs, the Stickers tab and saved stickers (specs/stickers/SPEC.md). Deletes are soft: see migration 0046. */
export class StickerService extends Context.Service<
  StickerService,
  {
    library(me: PersonId): Effect.Effect<StickerLibrary>
    pack(me: PersonId, id: StickerPackId): Effect.Effect<StickerPack, NotFound | Forbidden>
    /** `groupId` null: mine. A Group has at most MAX_PACKS too. */
    createPack(
      me: PersonId,
      name: string,
      share: StickerPackShare,
      groupId: GroupId | null,
    ): Effect.Effect<StickerPack, NotFound | Forbidden | Invalid>
    /** Making it "private" also takes it out of the libraries of the people who had added it. */
    updatePack(
      me: PersonId,
      id: StickerPackId,
      name: string,
      share: StickerPackShare,
    ): Effect.Effect<StickerPack, NotFound | Forbidden>
    deletePack(me: PersonId, id: StickerPackId): Effect.Effect<void, NotFound | Forbidden>
    addPack(
      me: PersonId,
      id: StickerPackId,
      added: boolean,
    ): Effect.Effect<StickerLibrary, NotFound | Forbidden | Invalid>
    reorderPacks(me: PersonId, ids: ReadonlyArray<StickerPackId>): Effect.Effect<StickerLibrary, Invalid>
    /** `mediaId` and the draft's sound must be my own uploads: a sticker's files are readable by everyone. */
    add(
      me: PersonId,
      packId: StickerPackId,
      mediaId: MediaId,
      draft: StickerDraft,
    ): Effect.Effect<Sticker, NotFound | Forbidden | Invalid>
    update(me: PersonId, id: StickerId, draft: StickerDraft): Effect.Effect<Sticker, NotFound | Forbidden | Invalid>
    remove(me: PersonId, id: StickerId): Effect.Effect<void, NotFound | Forbidden>
    reorder(
      me: PersonId,
      packId: StickerPackId,
      ids: ReadonlyArray<StickerId>,
    ): Effect.Effect<StickerPack, NotFound | Forbidden | Invalid>
    /** All packs get the copy, or none. `created`: the copies, in no order. */
    copy(
      me: PersonId,
      stickerId: StickerId,
      packIds: ReadonlyArray<StickerPackId>,
    ): Effect.Effect<StickerCopies, NotFound | Forbidden | Invalid>
    save(me: PersonId, stickerId: StickerId, saved: boolean): Effect.Effect<StickerLibrary, Forbidden | Invalid>
    /** For a decision about a report: out of its pack, or back in it. Whether that is allowed was asked. */
    setRemoved(id: string, removed: boolean): Effect.Effect<void>
    /** `stickers.changes`: an element each time my library may have changed. */
    changes(me: PersonId): Stream.Stream<"changed">
    /** The person joined or left the Group: they are told, if it has packs. */
    memberMoved(groupId: GroupId, member: string): Effect.Effect<void>
    /** The Group was deleted or brought back: `people`, who were or are in it, and everyone who added one of its packs are told. */
    groupMoved(groupId: GroupId, people: ReadonlyArray<PersonId>): Effect.Effect<void>
    /** The Group's name changed, which its packs show: everyone who has one of them is told. */
    groupRenamed(groupId: GroupId): Effect.Effect<void>
    /** Tells everyone who has my packs: my name shows on them. */
    ownerRenamed(me: PersonId): Effect.Effect<void>
    /**
     * In the transaction that deletes my account: my packs are gone for good. Answers who had them, to `tellGone` after
     * the commit. Stickers already sent keep showing.
     */
    retireOwner(me: PersonId): Effect.Effect<Array<string>>
    tellGone(people: ReadonlyArray<string>): Effect.Effect<void>
    /** Runs a change of the Group's roles or owner, then tells the members who may now edit its packs, or no longer may. */
    editorsChange<A, E, R>(
      of: { readonly groupId: GroupId } | { readonly roleId: RoleId },
      change: Effect.Effect<A, E, R>,
    ): Effect.Effect<A, E, R>
  }
>()("@nawah/server/stickers/StickerService") {
  static readonly layer = Layer.effect(
    StickerService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const permissions = yield* GroupPermissions
      const store = yield* MediaStore

      const transact = <A, E, R>(body: Effect.Effect<A, E, R>) =>
        sql.withTransaction(body).pipe(Effect.catchTag("SqlError", Effect.die))

      /** One person's list changes run one at a time, so a count and the insert after it agree. */
      const lockPerson = (me: PersonId) => sql`SELECT 1 FROM people WHERE id = ${me} FOR UPDATE`

      // ---- reading ---------------------------------------------------------------------------------------

      /** Live packs by id, with their stickers; `canEdit` depends on the reader. */
      const loadPacks = Effect.fnUntraced(function* (ids: ReadonlyArray<string>) {
        const out = new Map<string, Omit<StickerPack, "canEdit">>()
        if (ids.length === 0) return out
        const wanted = dedupe(ids)
        const packs = yield* sql<PackRow & { ownerName: string }>`
          SELECT ${sql.unsafe(PACK_COLUMNS)}, COALESCE(a.display_name, g.name) AS owner_name
          FROM sticker_packs p LEFT JOIN accounts a ON a.id = p.owner_id LEFT JOIN groups g ON g.id = p.group_id
          WHERE ${sql.in("p.id", wanted)} AND ${packLive(sql)}`
        const rows = yield* sql<StickerRow>`
          SELECT ${sql.unsafe(STICKER_COLUMNS)} FROM stickers s
          WHERE ${sql.in("s.pack_id", wanted)} AND s.deleted_at IS NULL ORDER BY s.position, s.id`
        const byPack = new Map<string, Array<Sticker>>()
        for (const r of rows) {
          const list = byPack.get(r.packId) ?? []
          list.push(toSticker(r))
          byPack.set(r.packId, list)
        }
        for (const p of packs)
          out.set(p.id, {
            id: p.id as StickerPackId,
            name: p.name,
            owner:
              p.groupId !== null
                ? { _tag: "Group", groupId: p.groupId as GroupId, name: p.ownerName }
                : { _tag: "Person", personId: asPerson(p.ownerId!), name: p.ownerName },
            share: p.share,
            stickers: byPack.get(p.id) ?? [],
            createdAt: p.createdAt,
          })
        return out
      })

      /** The packs of my own list, in order. A Group pack is left out while I am in the Group. */
      const ownList = (me: PersonId) => sql<{ packId: string; ownerId: string | null }>`
        SELECT l.pack_id, p.owner_id FROM sticker_library l JOIN sticker_packs p ON p.id = l.pack_id
        WHERE l.person_id = ${me} AND ${packLive(sql)} AND NOT EXISTS (
          SELECT 1 FROM group_members gm WHERE gm.group_id = p.group_id AND gm.member_id = l.person_id)
        ORDER BY l.position, l.pack_id`

      /** Member `gm` of Group `g` has ManageStickers there: `GroupPermissions.forGroup` in SQL. */
      const mayEdit = sql`(g.owner_id = gm.member_id OR EXISTS (
        SELECT 1 FROM group_roles r
        WHERE r.group_id = g.id AND (r.permissions & ${EDIT_BITS}::bigint) <> 0 AND (r.everyone OR EXISTS (
          SELECT 1 FROM group_member_roles mr WHERE mr.role_id = r.id AND mr.member_id = gm.member_id))))`

      const library = Effect.fn("StickerService.library")(function* (me: PersonId) {
        const mine = yield* ownList(me)
        const group = yield* sql<{ packId: string; canEdit: boolean }>`
          SELECT p.id AS pack_id, ${mayEdit} AS can_edit
          FROM group_members gm JOIN groups g ON g.id = gm.group_id JOIN sticker_packs p ON p.group_id = g.id
          WHERE gm.member_id = ${me} AND ${packLive(sql)}
          ORDER BY g.name, g.id, p.created_at, p.id`
        const saved = yield* sql<{ stickerId: string }>`
          SELECT sticker_id FROM saved_stickers WHERE person_id = ${me} ORDER BY seq DESC`
        const packs = yield* loadPacks([...mine, ...group].map((r) => r.packId))
        const stickers = yield* loadStickers(
          sql,
          saved.map((r) => r.stickerId),
        )
        const pick = (packId: string, canEdit: boolean): ReadonlyArray<StickerPack> => {
          const pack = packs.get(packId)
          return pack ? [{ ...pack, canEdit }] : []
        }
        return {
          packs: mine.flatMap((r) => pick(r.packId, r.ownerId === me)),
          groupPacks: group.flatMap((r) => pick(r.packId, r.canEdit)),
          saved: saved.map((r) => stickers.get(r.stickerId)!),
        } satisfies StickerLibrary
      }, Effect.orDie)

      // ---- telling people --------------------------------------------------------------------------------

      // Who to tell, and nothing else: each app then asks for its own library.
      const signals = yield* PubSub.sliding<ReadonlySet<string>>(4096)
      const signal = (people: ReadonlyArray<string>) =>
        people.length === 0 ? Effect.void : Effect.asVoid(PubSub.publish(signals, new Set(people)))

      const changes = (me: PersonId) =>
        Stream.fromPubSub(signals).pipe(
          Stream.filter((people) => people.has(me)),
          Stream.map(() => "changed" as const),
          // A session that reads slowly needs only the last one.
          Stream.buffer({ capacity: 1, strategy: "sliding" }),
        )

      /** Changed packs → who changed them (and was told at once); null when it was several people. */
      const changedPacks = new Map<string, PersonId | null>()
      /** Told with the next round, though they no longer have the pack. */
      const alsoTell = new Set<string>()
      const wake = yield* Queue.sliding<void>(1)

      /** Everyone who has the packs in their Stickers tab: the owner or Group, and whoever added them. */
      const audience = Effect.fnUntraced(function* (packIds: ReadonlyArray<string>) {
        if (packIds.length === 0) return []
        return yield* sql<{ packId: string; personId: string }>`
          SELECT pack_id, person_id FROM sticker_library WHERE ${sql.in("pack_id", packIds)}
          UNION
          SELECT p.id, gm.member_id FROM sticker_packs p JOIN group_members gm ON gm.group_id = p.group_id
          WHERE ${sql.in("p.id", packIds)} AND gm.member_id LIKE 'p\\_%'`
      })

      yield* Effect.gen(function* () {
        yield* Queue.take(wake)
        for (let i = 0; i < MAX_ROUNDS; i++) {
          yield* Effect.sleep(QUIET)
          if (Option.isNone(yield* Queue.poll(wake))) break
        }
        const packs = new Map(changedPacks)
        const people = new Set(alsoTell)
        changedPacks.clear()
        alsoTell.clear()
        const told = yield* audience([...packs.keys()]).pipe(
          // Kept for the next round, which the next change starts.
          Effect.tapCause(() =>
            Effect.sync(() => {
              for (const [id, by] of packs)
                changedPacks.set(id, !changedPacks.has(id) || changedPacks.get(id) === by ? by : null)
              for (const p of people) alsoTell.add(p)
            }),
          ),
        )
        for (const r of told) if (packs.get(r.packId) !== r.personId) people.add(r.personId)
        const all = [...people]
        for (let i = 0; i < all.length; i += TELL_CHUNK) {
          if (i > 0) yield* Effect.sleep(TELL_PAUSE)
          yield* signal(all.slice(i, i + TELL_CHUNK))
        }
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning("Telling people about sticker packs failed", cause)),
        Effect.forever,
        Effect.forkScoped,
      )

      /** I changed these packs: my sessions hear at once, everyone else who has them (and `more`) soon. */
      const tell = Effect.fnUntraced(function* (
        me: PersonId | null,
        packIds: ReadonlyArray<string>,
        more: ReadonlyArray<string> = [],
      ) {
        if (me !== null) yield* signal([me])
        for (const id of packIds) changedPacks.set(id, !changedPacks.has(id) || changedPacks.get(id) === me ? me : null)
        for (const p of more) if (p !== me) alsoTell.add(p)
        yield* Queue.offer(wake, undefined)
      })

      /** Tells my sessions, and answers my library. */
      const refreshMe = (me: PersonId) => Effect.andThen(signal([me]), library(me))

      const livePacks = (groupId: string) =>
        sql<{ id: string }>`SELECT p.id FROM sticker_packs p WHERE p.group_id = ${groupId} AND ${packLive(sql)}`

      const memberMoved = Effect.fn("StickerService.memberMoved")(function* (groupId: GroupId, member: string) {
        if (member.startsWith("p_") && (yield* livePacks(groupId)).length > 0) yield* signal([member])
      }, Effect.orDie)

      const groupMoved = Effect.fn("StickerService.groupMoved")(function* (
        groupId: GroupId,
        people: ReadonlyArray<PersonId>,
      ) {
        const packs = yield* sql<{ id: string }>`
          SELECT id FROM sticker_packs WHERE group_id = ${groupId} AND deleted_at IS NULL`
        if (packs.length === 0) return
        yield* tell(
          null,
          packs.map((p) => p.id),
          people,
        )
      }, Effect.orDie)

      const groupRenamed = Effect.fn("StickerService.groupRenamed")(function* (groupId: GroupId) {
        const packs = yield* livePacks(groupId)
        if (packs.length > 0)
          yield* tell(
            null,
            packs.map((p) => p.id),
          )
      }, Effect.orDie)

      /** My name shows on the packs I made. */
      const ownerRenamed = Effect.fn("StickerService.ownerRenamed")(function* (me: PersonId) {
        const packs = yield* sql<{ id: string }>`
          SELECT p.id FROM sticker_packs p WHERE p.owner_id = ${me} AND ${packLive(sql)}`
        if (packs.length > 0)
          yield* tell(
            me,
            packs.map((p) => p.id),
          )
      }, Effect.orDie)

      const editors = (groupId: string) =>
        sql<{ memberId: string }>`
          SELECT gm.member_id FROM group_members gm JOIN groups g ON g.id = gm.group_id
          WHERE g.id = ${groupId} AND gm.member_id LIKE 'p\\_%' AND ${mayEdit}
            AND EXISTS (SELECT 1 FROM sticker_packs p WHERE p.group_id = g.id AND ${packLive(sql)})`.pipe(
          Effect.map((rows) => new Set(rows.map((r) => r.memberId))),
          Effect.orDie,
        )

      const editorsChange = <A, E, R>(
        of: { readonly groupId: GroupId } | { readonly roleId: RoleId },
        change: Effect.Effect<A, E, R>,
      ): Effect.Effect<A, E, R> =>
        Effect.gen(function* () {
          const groupId =
            "groupId" in of
              ? of.groupId
              : (yield* sql<{ groupId: string }>`SELECT group_id FROM group_roles WHERE id = ${of.roleId}`.pipe(
                  Effect.orDie,
                ))[0]?.groupId
          // No such role: the change says so.
          if (groupId === undefined) return yield* change
          const before = yield* editors(groupId)
          const done = yield* change
          const after = yield* editors(groupId)
          const moved = [...before].filter((p) => !after.has(p)).concat([...after].filter((p) => !before.has(p)))
          if (moved.length > 0) yield* tell(null, [], moved)
          return done
        })

      // ---- who may edit ----------------------------------------------------------------------------------

      const canEdit = Effect.fnUntraced(function* (me: PersonId, pack: PackRow) {
        if (pack.groupId === null) return pack.ownerId === me
        const flags = yield* permissions.forGroup(pack.groupId as GroupId, me).pipe(Effect.orDie)
        return flags.includes("ManageStickers")
      })

      /** The live pack, locked until the transaction ends: what is counted or listed in it stays so. */
      const lockEditable = Effect.fnUntraced(function* (me: PersonId, id: string) {
        const [pack] = yield* sql<PackRow>`
          SELECT ${sql.unsafe(PACK_COLUMNS)} FROM sticker_packs p WHERE p.id = ${id} AND ${packLive(sql)} FOR UPDATE`
        if (!pack) return yield* new NotFound({ what: "sticker pack", id })
        if (!(yield* canEdit(me, pack))) return yield* cantEdit
        return pack
      })

      /** A sticker of a pack I can edit, the pack locked. Someone else's and one that never was answer the same. */
      const lockSticker = Effect.fnUntraced(function* (me: PersonId, id: StickerId) {
        const [found] = yield* sql<{ packId: string }>`SELECT pack_id FROM stickers WHERE id = ${id}`
        if (!found) return yield* cantEdit
        yield* lockEditable(me, found.packId).pipe(Effect.catchTag("NotFound", () => Effect.fail(cantEdit)))
        // Read again under the lock.
        const [sticker] = yield* sql<StickerRow>`
          SELECT ${sql.unsafe(STICKER_COLUMNS)} FROM stickers s WHERE s.id = ${id} AND s.deleted_at IS NULL`
        if (!sticker) return yield* new NotFound({ what: "sticker", id })
        return sticker
      })

      /** The live pack as an editor reads it. */
      const editedPack = Effect.fnUntraced(function* (id: string) {
        const pack = (yield* loadPacks([id]).pipe(Effect.orDie)).get(id)
        // Deleted by someone else right after my change.
        if (!pack) return yield* new NotFound({ what: "sticker pack", id })
        return { ...pack, canEdit: true } satisfies StickerPack
      })

      // ---- files -----------------------------------------------------------------------------------------

      /**
       * A file I uploaded. Anyone else's, a missing one and a proxied remote image are all NotFound: a sticker's file
       * becomes readable by everyone, so it must be the caller's to give.
       */
      const myUpload = Effect.fnUntraced(function* (me: PersonId, id: MediaId) {
        const [media] = yield* sql<{
          contentType: string
          size: number
          width: number | null
          height: number | null
          durationMs: number | null
          storageKey: string
        }>`
          SELECT content_type, size, width, height, duration_ms, storage_key FROM media m
          WHERE id = ${id} AND uploader_id = ${me} AND source_url_hash IS NULL AND NOT ${onlyEvidence(sql)}`.pipe(
          Effect.orDie,
        )
        if (!media) return yield* new NotFound({ what: "media", id })
        return media
      })

      const checkFile = Effect.fnUntraced(function* (me: PersonId, id: MediaId) {
        const media = yield* myUpload(me, id)
        const format = Object.hasOwn(STICKER_TYPES, media.contentType) ? STICKER_TYPES[media.contentType] : undefined
        if (!format) return yield* new Invalid({ message: "This kind of file can't be a sticker" })
        if (media.size > MAX_STICKER_BYTES)
          return yield* new Invalid({ message: `A sticker is at most ${MAX_STICKER_BYTES / 1024 / 1024} MB` })
        const file = yield* store.open(media.storageKey)
        if (!file) return yield* new NotFound({ what: "media", id })
        const bytes = new Uint8Array(yield* Effect.promise(() => file.slice(0, file.size).arrayBuffer()))
        const checked = checkStickerFile(media.contentType, bytes)
        if (checked && "fault" in checked) return yield* new Invalid({ message: checked.fault })
        return { format, width: checked?.width ?? media.width, height: checked?.height ?? media.height }
      })

      /** The length is what the uploader said (`X-Nawah-Media`): the server doesn't decode audio. */
      const checkSound = Effect.fnUntraced(function* (me: PersonId, id: MediaId | null) {
        if (id === null) return { id: null, ms: null }
        const media = yield* myUpload(me, id)
        if (!STICKER_SOUND_TYPES.includes(media.contentType))
          return yield* new Invalid({ message: "This kind of file can't be a sticker's sound" })
        if (media.size > MAX_STICKER_SOUND_BYTES)
          return yield* new Invalid({ message: `A sound is at most ${MAX_STICKER_SOUND_BYTES / 1024} KB` })
        if (media.durationMs === null || media.durationMs <= 0)
          return yield* new Invalid({ message: "Upload the sound with its length" })
        if (media.durationMs > MAX_STICKER_SOUND_MS)
          return yield* new Invalid({ message: `A sound is at most ${MAX_STICKER_SOUND_MS / 1000} seconds` })
        return { id: id as string, ms: media.durationMs }
      })

      const hold = (ids: ReadonlyArray<string>) =>
        holdMedia(ids).pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.flatMap((gone) => (gone === null ? Effect.void : new NotFound({ what: "media", id: gone }))),
        )

      /** Puts a sticker at the end of a pack the caller has locked. */
      const append = Effect.fnUntraced(function* (packId: string, s: Omit<StickerRow, "id" | "packId">) {
        const [{ n, top }] = (yield* sql<{ n: number; top: number }>`
          SELECT count(*)::int AS n, COALESCE(max(position), -1)::int AS top
          FROM stickers WHERE pack_id = ${packId} AND deleted_at IS NULL`) as [{ n: number; top: number }]
        if (n >= MAX_PACK_STICKERS) return yield* packFull
        yield* hold([s.mediaId, ...(s.soundMediaId === null ? [] : [s.soundMediaId])])
        const id = newId("st")
        yield* sql`
          INSERT INTO stickers (id, pack_id, position, media_id, format, width, height, name, tags, sound_media_id, sound_ms, created_at)
          VALUES (${id}, ${packId}, ${top + 1}, ${s.mediaId}, ${s.format}, ${s.width}, ${s.height}, ${s.name},
                  ${JSON.stringify(s.tags)}::jsonb, ${s.soundMediaId}, ${s.soundMs}, ${yield* now})`
        return toSticker({ ...s, id, packId })
      })

      // ---- packs -----------------------------------------------------------------------------------------

      const pack = Effect.fn("StickerService.pack")(function* (me: PersonId, id: StickerPackId) {
        const [row] = yield* sql<PackRow & { member: boolean }>`
          SELECT ${sql.unsafe(PACK_COLUMNS)}, EXISTS (
            SELECT 1 FROM group_members gm WHERE gm.group_id = p.group_id AND gm.member_id = ${me}) AS member
          FROM sticker_packs p WHERE p.id = ${id} AND ${packLive(sql)}`.pipe(Effect.orDie)
        if (!row) return yield* new NotFound({ what: "sticker pack", id })
        if (row.ownerId !== me && row.share !== "link" && !row.member)
          return yield* new Forbidden({ message: "This pack is private" })
        return { ...(yield* editedPack(id)), canEdit: yield* canEdit(me, row) }
      })

      /** At the end of my list; Invalid when it is full. The caller holds `lockPerson`. */
      const listPack = Effect.fnUntraced(function* (me: PersonId, packId: string) {
        const [{ n, top }] = (yield* sql<{ n: number; top: number }>`
          SELECT count(*)::int AS n, COALESCE(max(position), -1)::int AS top
          FROM sticker_library WHERE person_id = ${me}`) as [{ n: number; top: number }]
        if (n >= MAX_PACKS) return yield* tooManyPacks
        yield* sql`INSERT INTO sticker_library (person_id, pack_id, position) VALUES (${me}, ${packId}, ${top + 1})`
      })

      const createPack = Effect.fn("StickerService.createPack")(function* (
        me: PersonId,
        name: string,
        share: StickerPackShare,
        groupId: GroupId | null,
      ) {
        if (groupId !== null) yield* permissions.require(inGroup(groupId), me, "ManageStickers")
        const id = newId("sp")
        yield* transact(
          Effect.gen(function* () {
            if (groupId === null) yield* lockPerson(me)
            else {
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
              const [{ n }] = (yield* sql<{ n: number }>`
                SELECT count(*)::int AS n FROM sticker_packs WHERE group_id = ${groupId} AND deleted_at IS NULL`) as [
                { n: number },
              ]
              if (n >= MAX_PACKS) return yield* new Invalid({ message: `A Group can have at most ${MAX_PACKS} packs` })
            }
            yield* sql`
              INSERT INTO sticker_packs (id, name, owner_id, group_id, share, created_at)
              VALUES (${id}, ${name}, ${groupId === null ? me : null}, ${groupId}, ${share}, ${yield* now})`
            if (groupId === null) yield* listPack(me, id)
          }),
        )
        yield* tell(me, [id])
        return yield* editedPack(id)
      })

      const updatePack = Effect.fn("StickerService.updatePack")(function* (
        me: PersonId,
        id: StickerPackId,
        name: string,
        share: StickerPackShare,
      ) {
        const people = yield* transact(
          Effect.gen(function* () {
            const was = yield* lockEditable(me, id)
            const before = (yield* audience([id])).map((r) => r.personId)
            yield* sql`UPDATE sticker_packs SET name = ${name}, share = ${share} WHERE id = ${id}`
            // "Private": only its owner or Group uses the whole pack.
            if (share === "private")
              yield* sql`DELETE FROM sticker_library WHERE pack_id = ${id} AND person_id IS DISTINCT FROM ${was.ownerId}::text`
            return before
          }),
        )
        yield* tell(me, [id], share === "private" ? people : [])
        return yield* editedPack(id)
      })

      const deletePack = Effect.fn("StickerService.deletePack")(function* (me: PersonId, id: StickerPackId) {
        const people = yield* transact(
          Effect.gen(function* () {
            yield* lockEditable(me, id)
            const before = (yield* audience([id])).map((r) => r.personId)
            yield* sql`UPDATE sticker_packs SET deleted_at = ${yield* now} WHERE id = ${id}`
            yield* sql`DELETE FROM sticker_library WHERE pack_id = ${id}`
            return before
          }),
        )
        yield* tell(me, [], people)
      })

      const retireOwner = Effect.fn("StickerService.retireOwner")(function* (me: PersonId) {
        const packs = (yield* sql<{ id: string }>`SELECT id FROM sticker_packs WHERE owner_id = ${me} FOR UPDATE`).map(
          (p) => p.id,
        )
        if (packs.length === 0) return []
        const people = (yield* audience(packs)).map((r) => r.personId)
        yield* sql`
          UPDATE sticker_packs SET deleted_at = COALESCE(deleted_at, ${yield* now}), name = '' WHERE ${sql.in("id", packs)}`
        yield* sql`DELETE FROM sticker_library WHERE ${sql.in("pack_id", packs)}`
        return people
      }, Effect.orDie)

      const addPack = Effect.fn("StickerService.addPack")(function* (me: PersonId, id: StickerPackId, added: boolean) {
        yield* transact(
          Effect.gen(function* () {
            yield* lockPerson(me)
            // Shared lock: a delete or a switch to "private" waits, then takes this row away again.
            const [row] = yield* sql<PackRow & { listed: boolean; member: boolean }>`
              SELECT ${sql.unsafe(PACK_COLUMNS)},
                EXISTS (SELECT 1 FROM sticker_library l WHERE l.pack_id = p.id AND l.person_id = ${me}) AS listed,
                EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = p.group_id AND gm.member_id = ${me}) AS member
              FROM sticker_packs p WHERE p.id = ${id} AND ${packLive(sql)} FOR SHARE OF p`
            if (!added) {
              if (row?.ownerId === me) return yield* new Invalid({ message: "Delete your own pack instead" })
              yield* sql`DELETE FROM sticker_library WHERE pack_id = ${id} AND person_id = ${me}`
              return
            }
            if (!row) return yield* new NotFound({ what: "sticker pack", id })
            // Already there: in my list, or among my Groups' packs.
            if (row.listed || row.member) return
            if (row.share !== "link") return yield* new Forbidden({ message: "This pack is private" })
            yield* listPack(me, id)
          }),
        )
        return yield* refreshMe(me)
      })

      const sameSet = (ids: ReadonlyArray<string>, all: ReadonlyArray<string>) => {
        const set = new Set(ids)
        return set.size === ids.length && ids.length === all.length && all.every((a) => set.has(a))
      }

      const reorderPacks = Effect.fn("StickerService.reorderPacks")(function* (
        me: PersonId,
        ids: ReadonlyArray<StickerPackId>,
      ) {
        yield* transact(
          Effect.gen(function* () {
            yield* lockPerson(me)
            const mine = (yield* ownList(me)).map((r) => r.packId)
            if (!sameSet(ids, mine)) return yield* new Invalid({ message: "List every pack exactly once" })
            yield* sql`
              UPDATE sticker_library l SET position = o.n::int
              FROM unnest(${ids}::text[]) WITH ORDINALITY AS o (id, n)
              WHERE l.person_id = ${me} AND l.pack_id = o.id`
          }),
        )
        return yield* refreshMe(me)
      })

      // ---- stickers --------------------------------------------------------------------------------------

      const add = Effect.fn("StickerService.add")(function* (
        me: PersonId,
        packId: StickerPackId,
        mediaId: MediaId,
        draft: StickerDraft,
      ) {
        // Reads the file, so before the lock.
        const file = yield* checkFile(me, mediaId)
        const sound = yield* checkSound(me, draft.soundMediaId)
        const sticker = yield* transact(
          Effect.andThen(
            lockEditable(me, packId),
            append(packId, {
              ...file,
              mediaId,
              name: draft.name,
              tags: draft.tags,
              soundMediaId: sound.id,
              soundMs: sound.ms,
            }),
          ),
        )
        yield* tell(me, [packId])
        return sticker
      })

      const update = Effect.fn("StickerService.update")(function* (me: PersonId, id: StickerId, draft: StickerDraft) {
        const sticker = yield* transact(
          Effect.gen(function* () {
            const was = yield* lockSticker(me, id)
            // The sound it already has may be someone else's upload: a copy, or another manager's.
            const sound =
              draft.soundMediaId === was.soundMediaId
                ? { id: was.soundMediaId, ms: was.soundMs }
                : yield* checkSound(me, draft.soundMediaId)
            if (sound.id !== null) yield* hold([sound.id])
            yield* sql`
              UPDATE stickers SET name = ${draft.name}, tags = ${JSON.stringify(draft.tags)}::jsonb,
                sound_media_id = ${sound.id}, sound_ms = ${sound.ms}
              WHERE id = ${id}`
            if (was.soundMediaId !== null && was.soundMediaId !== sound.id)
              yield* trashUnusedMedia([was.soundMediaId]).pipe(Effect.provideService(SqlClient.SqlClient, sql))
            return toSticker({
              ...was,
              name: draft.name,
              tags: draft.tags,
              soundMediaId: sound.id,
              soundMs: sound.ms,
            })
          }),
        )
        // Whoever saved it too: a send with its old fallback would be refused.
        const savers = yield* sql<{ personId: string }>`
          SELECT person_id FROM saved_stickers WHERE sticker_id = ${id}`.pipe(Effect.orDie)
        yield* tell(
          me,
          [sticker.packId],
          savers.map((r) => r.personId),
        )
        return sticker
      })

      const remove = Effect.fn("StickerService.remove")(function* (me: PersonId, id: StickerId) {
        const { packId } = yield* transact(
          lockSticker(me, id).pipe(
            Effect.tap(() => Effect.flatMap(now, (t) => sql`UPDATE stickers SET deleted_at = ${t} WHERE id = ${id}`)),
          ),
        )
        yield* tell(me, [packId])
      })

      const setRemoved = Effect.fn("StickerService.setRemoved")(function* (id: string, removed: boolean) {
        const t = removed ? yield* now : null
        const rows = yield* sql<{ packId: string }>`
          UPDATE stickers SET deleted_at = ${t}::float8 WHERE id = ${id} RETURNING pack_id`.pipe(Effect.orDie)
        yield* tell(
          null,
          rows.map((r) => r.packId),
        )
      })

      const reorder = Effect.fn("StickerService.reorder")(function* (
        me: PersonId,
        packId: StickerPackId,
        ids: ReadonlyArray<StickerId>,
      ) {
        yield* transact(
          Effect.gen(function* () {
            yield* lockEditable(me, packId)
            const all = yield* sql<{ id: string }>`
              SELECT id FROM stickers WHERE pack_id = ${packId} AND deleted_at IS NULL`
            if (
              !sameSet(
                ids,
                all.map((s) => s.id),
              )
            )
              return yield* new Invalid({ message: "List every sticker exactly once" })
            yield* sql`
              UPDATE stickers s SET position = o.n::int
              FROM unnest(${ids}::text[]) WITH ORDINALITY AS o (id, n) WHERE s.id = o.id`
          }),
        )
        yield* tell(me, [packId])
        return yield* editedPack(packId)
      })

      const copy = Effect.fn("StickerService.copy")(function* (
        me: PersonId,
        stickerId: StickerId,
        packIds: ReadonlyArray<StickerPackId>,
      ) {
        const source = (yield* visibleStickers(sql, me, [stickerId]).pipe(Effect.orDie)).get(stickerId)
        if (!source) return yield* NOT_VISIBLE
        // In id order, so two copies into the same packs never wait on each other.
        const targets = dedupe(packIds).sort()
        const created = yield* transact(
          Effect.forEach(targets, (id) => Effect.andThen(lockEditable(me, id), append(id, source))),
        )
        yield* tell(me, targets)
        return { library: yield* library(me), created: created.map((c) => c.id) }
      })

      const save = Effect.fn("StickerService.save")(function* (me: PersonId, stickerId: StickerId, saved: boolean) {
        yield* transact(
          Effect.gen(function* () {
            if (!saved) {
              yield* sql`DELETE FROM saved_stickers WHERE person_id = ${me} AND sticker_id = ${stickerId}`
              return
            }
            yield* lockPerson(me)
            // A saved sticker is a visible one, so saving it again passes here.
            if (!(yield* visibleStickers(sql, me, [stickerId])).has(stickerId)) return yield* NOT_VISIBLE
            const others = yield* sql<{ n: number }>`
              SELECT count(*)::int AS n FROM saved_stickers WHERE person_id = ${me} AND sticker_id <> ${stickerId}`
            if (others[0]!.n >= MAX_SAVED_STICKERS)
              return yield* new Invalid({ message: `You can save at most ${MAX_SAVED_STICKERS} stickers` })
            yield* sql`INSERT INTO saved_stickers (person_id, sticker_id) VALUES (${me}, ${stickerId}) ON CONFLICT DO NOTHING`
          }),
        )
        return yield* refreshMe(me)
      })

      return StickerService.of({
        library,
        pack,
        createPack,
        updatePack,
        deletePack,
        addPack,
        reorderPacks,
        add,
        update,
        remove,
        reorder,
        copy,
        save,
        setRemoved,
        changes,
        memberMoved,
        groupMoved,
        groupRenamed,
        ownerRenamed,
        retireOwner,
        tellGone: (people) => tell(null, [], people),
        editorsChange,
      })
    }),
  )
}

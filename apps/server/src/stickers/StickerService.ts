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
  type Sticker,
  STICKER_SOUND_TYPES,
  STICKER_TYPES,
  type StickerDraft,
  type StickerId,
  type StickerLibrary,
  type StickerPack,
  type StickerPackId,
  type StickerPackShare,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { LiveEvents } from "../events/LiveEvents.ts"
import { MediaStore } from "../media/MediaStore.ts"
import { GroupPermissions, inGroup } from "../permissions/GroupPermissions.ts"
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

/** People told in one go: their libraries are loaded together. */
const PUBLISH_CHUNK = 100

const packFull = new Invalid({ message: `A pack holds at most ${MAX_PACK_STICKERS} stickers` })
const tooManyPacks = new Invalid({ message: `You can have at most ${MAX_PACKS} packs` })
const cantEdit = new Forbidden({ message: "You can't edit this pack" })

/** Sticker packs, the Stickers tab and saved stickers (specs/stickers/SPEC.md). Deletes are soft: see migration 0043. */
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
    /** All packs get the copy, or none. */
    copy(
      me: PersonId,
      stickerId: StickerId,
      packIds: ReadonlyArray<StickerPackId>,
    ): Effect.Effect<StickerLibrary, NotFound | Forbidden | Invalid>
    save(me: PersonId, stickerId: StickerId, saved: boolean): Effect.Effect<StickerLibrary, Forbidden | Invalid>
    /** Pushes `StickersChanged` to these people: their Groups changed. */
    refresh(people: ReadonlyArray<PersonId>): Effect.Effect<void>
  }
>()("@nawah/server/stickers/StickerService") {
  static readonly layer = Layer.effect(
    StickerService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const events = yield* LiveEvents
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

      /** The packs of these people's own lists, in order. A Group pack is left out while its reader is in the Group. */
      const ownList = (people: ReadonlyArray<string>) => sql<{
        personId: string
        packId: string
        ownerId: string | null
      }>`
        SELECT l.person_id, l.pack_id, p.owner_id FROM sticker_library l JOIN sticker_packs p ON p.id = l.pack_id
        WHERE ${sql.in("l.person_id", people)} AND ${packLive(sql)} AND NOT EXISTS (
          SELECT 1 FROM group_members gm WHERE gm.group_id = p.group_id AND gm.member_id = l.person_id)
        ORDER BY l.position, l.pack_id`

      /** The libraries of several people, in a fixed number of queries. */
      const libraries = Effect.fnUntraced(function* (people: ReadonlyArray<PersonId>) {
        const mine = yield* ownList(people)
        // `can_edit` is `GroupPermissions.forGroup` having ManageStickers, for many members at once.
        const group = yield* sql<{ personId: string; packId: string; canEdit: boolean }>`
          SELECT gm.member_id AS person_id, p.id AS pack_id, (g.owner_id = gm.member_id OR EXISTS (
            SELECT 1 FROM group_roles r
            WHERE r.group_id = g.id AND (r.permissions & ${EDIT_BITS}::bigint) <> 0 AND (r.everyone OR EXISTS (
              SELECT 1 FROM group_member_roles mr WHERE mr.role_id = r.id AND mr.member_id = gm.member_id)))) AS can_edit
          FROM group_members gm JOIN groups g ON g.id = gm.group_id JOIN sticker_packs p ON p.group_id = g.id
          WHERE ${sql.in("gm.member_id", people)} AND ${packLive(sql)}
          ORDER BY g.name, g.id, p.created_at, p.id`
        const saved = yield* sql<{ personId: string; stickerId: string }>`
          SELECT person_id, sticker_id FROM saved_stickers WHERE ${sql.in("person_id", people)} ORDER BY seq DESC`
        const packs = yield* loadPacks([...mine, ...group].map((r) => r.packId))
        const stickers = yield* loadStickers(
          sql,
          saved.map((s) => s.stickerId),
        )
        const lists = new Map(
          people.map((p) => [
            p as string,
            { packs: [] as Array<StickerPack>, groupPacks: [] as Array<StickerPack>, saved: [] as Array<Sticker> },
          ]),
        )
        for (const r of mine) {
          const pack = packs.get(r.packId)
          if (pack) lists.get(r.personId)!.packs.push({ ...pack, canEdit: r.ownerId === r.personId })
        }
        for (const r of group) {
          const pack = packs.get(r.packId)
          if (pack) lists.get(r.personId)!.groupPacks.push({ ...pack, canEdit: r.canEdit })
        }
        for (const r of saved) lists.get(r.personId)!.saved.push(stickers.get(r.stickerId)!)
        return lists as ReadonlyMap<string, StickerLibrary>
      })

      const library = Effect.fn("StickerService.library")(function* (me: PersonId) {
        return (yield* libraries([me])).get(me)!
      }, Effect.orDie)

      const refresh = Effect.fn("StickerService.refresh")(function* (people: ReadonlyArray<PersonId>) {
        const all = dedupe(people).filter((p) => p.startsWith("p_"))
        for (let i = 0; i < all.length; i += PUBLISH_CHUNK)
          for (const [person, mine] of yield* libraries(all.slice(i, i + PUBLISH_CHUNK)))
            yield* events.publish([asPerson(person)], { _tag: "StickersChanged", library: mine })
      }, Effect.orDie)

      /** Tells my sessions, and answers what they were told. */
      const refreshMe = (me: PersonId) =>
        library(me).pipe(Effect.tap((mine) => events.publish([me], { _tag: "StickersChanged", library: mine })))

      /** Everyone who has the pack in their Stickers tab: its owner or Group, and whoever added it. */
      const audience = Effect.fnUntraced(function* (packIds: ReadonlyArray<string>) {
        const rows = yield* sql<{ personId: string }>`
          SELECT person_id FROM sticker_library WHERE ${sql.in("pack_id", packIds)}
          UNION
          SELECT gm.member_id FROM sticker_packs p JOIN group_members gm ON gm.group_id = p.group_id
          WHERE ${sql.in("p.id", packIds)} AND gm.member_id LIKE 'p\\_%'`
        return rows.map((r) => asPerson(r.personId))
      })

      const tell = Effect.fnUntraced(function* (packIds: ReadonlyArray<string>) {
        yield* refresh(yield* audience(packIds).pipe(Effect.orDie))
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
          SELECT content_type, size, width, height, duration_ms, storage_key FROM media
          WHERE id = ${id} AND uploader_id = ${me} AND source_url_hash IS NULL`.pipe(Effect.orDie)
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

      /** Puts a sticker at the end of a pack the caller has locked. */
      const append = Effect.fnUntraced(function* (packId: string, s: Omit<StickerRow, "id" | "packId">) {
        const [{ n, top }] = (yield* sql<{ n: number; top: number }>`
          SELECT count(*)::int AS n, COALESCE(max(position), -1)::int AS top
          FROM stickers WHERE pack_id = ${packId} AND deleted_at IS NULL`) as [{ n: number; top: number }]
        if (n >= MAX_PACK_STICKERS) return yield* packFull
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
        yield* tell([id])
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
            const before = yield* audience([id])
            yield* sql`UPDATE sticker_packs SET name = ${name}, share = ${share} WHERE id = ${id}`
            // "Private": only its owner or Group uses the whole pack.
            if (share === "private")
              yield* sql`DELETE FROM sticker_library WHERE pack_id = ${id} AND person_id IS DISTINCT FROM ${was.ownerId}::text`
            return before
          }),
        )
        yield* refresh(people)
        return yield* editedPack(id)
      })

      const deletePack = Effect.fn("StickerService.deletePack")(function* (me: PersonId, id: StickerPackId) {
        const people = yield* transact(
          Effect.gen(function* () {
            yield* lockEditable(me, id)
            const before = yield* audience([id])
            yield* sql`UPDATE sticker_packs SET deleted_at = ${yield* now} WHERE id = ${id}`
            yield* sql`DELETE FROM sticker_library WHERE pack_id = ${id}`
            return before
          }),
        )
        yield* refresh(people)
      })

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
            const mine = (yield* ownList([me])).map((r) => r.packId)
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
        yield* tell([packId])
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
            yield* sql`
              UPDATE stickers SET name = ${draft.name}, tags = ${JSON.stringify(draft.tags)}::jsonb,
                sound_media_id = ${sound.id}, sound_ms = ${sound.ms}
              WHERE id = ${id}`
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
        const readers = yield* audience([sticker.packId]).pipe(Effect.orDie)
        yield* refresh([...readers, ...savers.map((r) => asPerson(r.personId))])
        return sticker
      })

      const remove = Effect.fn("StickerService.remove")(function* (me: PersonId, id: StickerId) {
        const { packId } = yield* transact(
          lockSticker(me, id).pipe(
            Effect.tap(() => Effect.flatMap(now, (t) => sql`UPDATE stickers SET deleted_at = ${t} WHERE id = ${id}`)),
          ),
        )
        yield* tell([packId])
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
        yield* tell([packId])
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
        yield* transact(
          Effect.forEach(targets, (id) => Effect.andThen(lockEditable(me, id), append(id, source)), { discard: true }),
        )
        yield* tell(targets)
        return yield* library(me)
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
        refresh,
      })
    }),
  )
}

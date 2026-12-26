import {
  chatRefKey,
  type ChatRef,
  type ConversationId,
  type Folder,
  type FolderChannel,
  type FolderDraft,
  type FolderId,
  type FolderState,
  type FolderTypes,
  Invalid,
  MAX_FOLDERS,
  MAX_FOLDER_CHATS,
  MAX_PINNED,
  MUTE_FOREVER,
  NotFound,
  type GroupId,
  type NotifyLevel,
  type PersonId,
  sameChat,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { newId, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"

interface FolderRow {
  readonly id: string
  readonly name: string
  readonly emoji: string | null
  readonly types: string
  readonly include: string
  readonly exclude: string
  readonly pinned: string
  readonly excludeRead: boolean
  readonly excludeMuted: boolean
  readonly channels: string
}

/** jsonb is read as text: the client's camelCase transform must not touch `_tag`. */
const FOLDER_COLUMNS = `id, name, emoji, types::text AS types, include::text AS include, exclude::text AS exclude,
  pinned::text AS pinned, exclude_read, exclude_muted, channels::text AS channels`

/** A mute ends in the future, or never (`MUTE_FOREVER`); null unmutes. */
export const requireMuteTime = Effect.fnUntraced(function* (until: number | null) {
  if (until !== null && until !== MUTE_FOREVER && !(until > (yield* now)))
    return yield* new Invalid({ message: "Mute until a time in the future" })
})

const uniq = (chats: ReadonlyArray<ChatRef>): Array<ChatRef> => {
  const seen = new Set<string>()
  return chats.filter((c) => {
    const k = chatRefKey(c)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

const without = (chats: ReadonlyArray<ChatRef>, drop: ReadonlyArray<ChatRef>): Array<ChatRef> => {
  const keys = new Set(drop.map(chatRefKey))
  return chats.filter((c) => !keys.has(chatRefKey(c)))
}

const clean = (draft: FolderDraft): FolderDraft => {
  const include = uniq(draft.include)
  const pinned = uniq(draft.pinned)
  const seenChannels = new Set<string>()
  const channels = draft.channels.filter((c) => !seenChannels.has(c.channelId) && !!seenChannels.add(c.channelId))
  // A chat I picked is never also excluded, and a pin always wins.
  const exclude = without(uniq(draft.exclude), [...include, ...pinned])
  return { ...draft, include, exclude, pinned, channels }
}

const tooMany = new Invalid({ message: `A list holds at most ${MAX_FOLDER_CHATS} chats` })

/** My folders, my pins in All chats and the mute of a chat (Telegram's chat folders), all on my account. */
export class FolderService extends Context.Service<
  FolderService,
  {
    get(me: PersonId): Effect.Effect<FolderState>
    create(me: PersonId, draft: FolderDraft): Effect.Effect<Folder, Invalid>
    update(me: PersonId, id: FolderId, draft: FolderDraft): Effect.Effect<Folder, Invalid | NotFound>
    remove(me: PersonId, id: FolderId): Effect.Effect<void, NotFound>
    /** `ids` is every folder of mine, once each. */
    reorder(me: PersonId, ids: ReadonlyArray<FolderId>): Effect.Effect<void, Invalid>
    setChat(me: PersonId, id: FolderId, chat: ChatRef, member: boolean): Effect.Effect<Folder, Invalid | NotFound>
    /** `folderId` null is All chats. */
    pin(
      me: PersonId,
      folderId: FolderId | null,
      chat: ChatRef,
      pinned: boolean,
    ): Effect.Effect<FolderState, Invalid | NotFound>
    reorderPins(
      me: PersonId,
      folderId: FolderId | null,
      chats: ReadonlyArray<ChatRef>,
    ): Effect.Effect<FolderState, Invalid | NotFound>
    /** `until` null unmutes. A Room too, by its conversation. Pushes my updated home row (a Room: its Group's). */
    mute(me: PersonId, chat: ChatRef, until: number | null): Effect.Effect<void, Invalid>
    /** How much a chat, Group or Room tells me; null: a Room follows its Group, anything else is `all`. Pushes as `mute`. */
    setLevel(me: PersonId, chat: ChatRef, level: NotifyLevel | null): Effect.Effect<void, Invalid>
  }
>()("@nawah/server/folders/FolderService") {
  static readonly layer = Layer.effect(
    FolderService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const events = yield* LiveEvents
      const conversations = yield* ConversationService

      /** The keys of the chats among `chats` that are on my home list: my conversations (not rooms) and my Groups. */
      const visibleKeys = Effect.fnUntraced(function* (me: PersonId, chats: ReadonlyArray<ChatRef>) {
        const convIds = uniq(chats)
          .filter((c) => c._tag === "Conversation")
          .map((c) => c.id)
        const groupIds = uniq(chats)
          .filter((c) => c._tag === "Group")
          .map((c) => c.id)
        const out = new Set<string>()
        if (convIds.length > 0) {
          const rows = yield* sql<{ id: string }>`
            SELECT c.id FROM participants p JOIN conversations c ON c.id = p.conversation_id
            WHERE p.member_id = ${me} AND c.kind NOT IN ('room', 'channel') AND ${sql.in("c.id", convIds)}`
          for (const r of rows) out.add(`c:${r.id}`)
        }
        if (groupIds.length > 0) {
          const rows = yield* sql<{ groupId: string }>`
            SELECT group_id FROM group_members
            WHERE member_id = ${me} AND ${sql.in("group_id", groupIds)} AND ${workspace.groupShown(sql`group_id`)}`
          for (const r of rows) out.add(`g:${r.groupId}`)
        }
        return out
      })

      /** The channel ids among `ids` that I subscribe to. */
      const subscribedChannels = Effect.fnUntraced(function* (me: PersonId, ids: ReadonlyArray<string>) {
        if (ids.length === 0) return new Set<string>()
        const rows = yield* sql<{ channelId: string }>`
          SELECT channel_id FROM channel_members WHERE member_id = ${me} AND ${sql.in("channel_id", ids)}`
        return new Set(rows.map((r) => r.channelId))
      })

      const requireVisible = Effect.fnUntraced(function* (me: PersonId, chats: ReadonlyArray<ChatRef>) {
        const seen = yield* visibleKeys(me, chats).pipe(Effect.orDie)
        if (chats.some((c) => !seen.has(chatRefKey(c))))
          return yield* new Invalid({ message: "That chat isn't in your list" })
      })

      const parse = (r: FolderRow): Folder => ({
        id: r.id as FolderId,
        name: r.name,
        emoji: r.emoji,
        types: (() => {
          const t = JSON.parse(r.types) as Partial<FolderTypes>
          return {
            contacts: false,
            nonContacts: false,
            groups: false,
            bots: false,
            ...t,
            channels: t.channels ?? false,
          }
        })(),
        include: JSON.parse(r.include) as Array<ChatRef>,
        exclude: JSON.parse(r.exclude) as Array<ChatRef>,
        pinned: JSON.parse(r.pinned) as Array<ChatRef>,
        excludeRead: r.excludeRead,
        excludeMuted: r.excludeMuted,
        channels: JSON.parse(r.channels) as Array<FolderChannel>,
      })

      const loadFolders = Effect.fnUntraced(function* (me: PersonId) {
        const rows = yield* sql<FolderRow>`
          SELECT ${sql.unsafe(FOLDER_COLUMNS)} FROM chat_folders WHERE person_id = ${me} ORDER BY position, id`
        return rows.map(parse)
      })

      const loadPins = Effect.fnUntraced(function* (me: PersonId) {
        const [row] = yield* sql<{
          pinnedChats: string
        }>`SELECT pinned_chats::text AS pinned_chats FROM people WHERE id = ${me}`
        return row ? (JSON.parse(row.pinnedChats) as Array<ChatRef>) : []
      })

      /** The state as I may see it: refs to chats I can no longer see are dropped. */
      const state = Effect.fnUntraced(function* (me: PersonId) {
        const folders = yield* loadFolders(me)
        const pins = yield* loadPins(me)
        const all = [...pins, ...folders.flatMap((f) => [...f.include, ...f.exclude, ...f.pinned])]
        const seen = yield* visibleKeys(me, all)
        const keep = (cs: ReadonlyArray<ChatRef>) => cs.filter((c) => seen.has(chatRefKey(c)))
        const channelsSeen = yield* subscribedChannels(
          me,
          folders.flatMap((f) => f.channels.map((c) => c.channelId)),
        )
        return {
          folders: folders.map((f) => ({
            ...f,
            channels: f.channels.filter((c) => channelsSeen.has(c.channelId)),
            include: keep(f.include),
            exclude: keep(f.exclude),
            pinned: keep(f.pinned),
          })),
          pinned: keep(pins),
        } satisfies FolderState
      })

      const get = Effect.fn("FolderService.get")(function* (me: PersonId) {
        return yield* state(me)
      }, Effect.orDie)

      const publish = Effect.fnUntraced(function* (me: PersonId) {
        const s = yield* state(me).pipe(Effect.orDie)
        yield* events.publish([me], { _tag: "FoldersChanged", state: s })
        return s
      })

      /** One person's changes run one at a time: the checks and the write see the same folders. */
      const locked = <A, E, R>(me: PersonId, body: Effect.Effect<A, E, R>) =>
        sql
          .withTransaction(Effect.andThen(sql`SELECT 1 FROM people WHERE id = ${me} FOR UPDATE`, body))
          .pipe(Effect.catchTag("SqlError", Effect.die))

      const findFolder = Effect.fnUntraced(function* (me: PersonId, id: FolderId) {
        const [row] = yield* sql<FolderRow>`
          SELECT ${sql.unsafe(FOLDER_COLUMNS)} FROM chat_folders WHERE id = ${id} AND person_id = ${me}`
        if (!row) return yield* new NotFound({ what: "folder", id })
        return parse(row)
      })

      const checkDraft = Effect.fnUntraced(function* (me: PersonId, draft: FolderDraft) {
        const next = clean(draft)
        if (
          next.include.length > MAX_FOLDER_CHATS ||
          next.exclude.length > MAX_FOLDER_CHATS ||
          next.pinned.length > MAX_FOLDER_CHATS
        )
          return yield* tooMany
        yield* requireVisible(me, [...next.include, ...next.exclude, ...next.pinned])
        if (next.channels.length > MAX_FOLDER_CHATS) return yield* tooMany
        const mineChannels = yield* subscribedChannels(
          me,
          next.channels.map((c) => c.channelId),
        ).pipe(Effect.orDie)
        if (next.channels.some((c) => !mineChannels.has(c.channelId)))
          return yield* new Invalid({ message: "You can pick channels you subscribe to" })
        return next
      })

      const write = (id: string, d: FolderDraft) => sql`
        UPDATE chat_folders SET name = ${d.name}, emoji = ${d.emoji}, types = ${JSON.stringify(d.types)}::jsonb,
          include = ${JSON.stringify(d.include)}::jsonb, exclude = ${JSON.stringify(d.exclude)}::jsonb,
          pinned = ${JSON.stringify(d.pinned)}::jsonb, exclude_read = ${d.excludeRead}, exclude_muted = ${d.excludeMuted},
          channels = ${JSON.stringify(d.channels)}::jsonb
        WHERE id = ${id}`

      /**
       * The Groups in a stored list that the workspace hides or that are deleted: a rewrite keeps them, so they come back
       * with an open server, or with the Group.
       */
      const hiddenIn = Effect.fnUntraced(function* (chats: ReadonlyArray<ChatRef>) {
        const ids = chats.flatMap((c) => (c._tag === "Group" ? [c.id as string] : []))
        if (ids.length === 0) return []
        const rows = yield* sql<{ id: string }>`
          SELECT g.id FROM groups g WHERE ${sql.in("g.id", ids)} AND NOT ${workspace.groupShown(sql`g.id`)}`
        const hidden = new Set(rows.map((r) => r.id))
        return chats.filter((c) => c._tag === "Group" && hidden.has(c.id))
      })

      const create = Effect.fn("FolderService.create")(function* (me: PersonId, draft: FolderDraft) {
        const folder = yield* locked(
          me,
          Effect.gen(function* () {
            const [{ n, top } = { n: 0, top: -1 }] = yield* sql<{ n: number; top: number }>`
              SELECT count(*)::int AS n, COALESCE(max(position), -1)::int AS top FROM chat_folders WHERE person_id = ${me}`
            if (n >= MAX_FOLDERS) return yield* new Invalid({ message: `You can have at most ${MAX_FOLDERS} folders` })
            const next = yield* checkDraft(me, draft)
            const id = newId("fo") as FolderId
            yield* sql`
              INSERT INTO chat_folders (id, person_id, position, name, emoji, types, include, exclude, pinned, exclude_read, exclude_muted, channels, created_at)
              VALUES (${id}, ${me}, ${top + 1}, ${next.name}, ${next.emoji}, ${JSON.stringify(next.types)}::jsonb,
                ${JSON.stringify(next.include)}::jsonb, ${JSON.stringify(next.exclude)}::jsonb, ${JSON.stringify(next.pinned)}::jsonb,
                ${next.excludeRead}, ${next.excludeMuted}, ${JSON.stringify(next.channels)}::jsonb, ${yield* now})`
            return { id, ...next } satisfies Folder
          }),
        )
        yield* publish(me)
        return folder
      })

      const update = Effect.fn("FolderService.update")(function* (me: PersonId, id: FolderId, draft: FolderDraft) {
        const folder = yield* locked(
          me,
          Effect.gen(function* () {
            const old = yield* findFolder(me, id)
            const next = yield* checkDraft(me, draft)
            yield* write(id, {
              ...next,
              include: [...next.include, ...(yield* hiddenIn(old.include))],
              exclude: [...next.exclude, ...(yield* hiddenIn(old.exclude))],
              pinned: [...next.pinned, ...(yield* hiddenIn(old.pinned))],
            })
            return { id, ...next } satisfies Folder
          }),
        )
        yield* publish(me)
        return folder
      })

      const remove = Effect.fn("FolderService.remove")(function* (me: PersonId, id: FolderId) {
        yield* locked(
          me,
          Effect.gen(function* () {
            yield* findFolder(me, id)
            yield* sql`DELETE FROM chat_folders WHERE id = ${id}`
          }),
        )
        yield* publish(me)
      })

      const reorder = Effect.fn("FolderService.reorder")(function* (me: PersonId, ids: ReadonlyArray<FolderId>) {
        yield* locked(
          me,
          Effect.gen(function* () {
            const mine = (yield* sql<{ id: string }>`SELECT id FROM chat_folders WHERE person_id = ${me}`).map(
              (r) => r.id,
            )
            if (new Set(ids).size !== ids.length || ids.length !== mine.length || ids.some((i) => !mine.includes(i)))
              return yield* new Invalid({ message: "List every folder exactly once" })
            yield* Effect.forEach(
              ids,
              (id, position) => sql`UPDATE chat_folders SET position = ${position} WHERE id = ${id}`,
              {
                discard: true,
              },
            )
          }),
        )
        yield* publish(me)
      })

      /** Does a folder with these types take the chat on its own (Telegram puts a removed chat in `exclude` only then). */
      const typesMatch = Effect.fnUntraced(function* (me: PersonId, chat: ChatRef, types: FolderTypes) {
        if (chat._tag === "Group") return types.groups
        const [c] = yield* sql<{ kind: string }>`SELECT kind FROM conversations WHERE id = ${chat.id}`
        if (!c) return false
        if (c.kind === "bot-chat") return types.bots
        if (c.kind !== "chat") return false
        const [row] = yield* sql<{ contact: boolean }>`
          SELECT EXISTS (
            SELECT 1 FROM participants p JOIN contacts k ON k.contact_id = p.member_id AND k.person_id = ${me}
            WHERE p.conversation_id = ${chat.id} AND p.member_id <> ${me}) AS contact`
        return row?.contact ? types.contacts : types.nonContacts
      })

      const setChat = Effect.fn("FolderService.setChat")(function* (
        me: PersonId,
        id: FolderId,
        chat: ChatRef,
        member: boolean,
      ) {
        const folder = yield* locked(
          me,
          Effect.gen(function* () {
            const f = yield* findFolder(me, id)
            yield* requireVisible(me, [chat])
            const others = (cs: ReadonlyArray<ChatRef>) => cs.filter((c) => !sameChat(c, chat))
            let next: FolderDraft
            if (member) {
              next = { ...f, include: [chat, ...others(f.include)], exclude: others(f.exclude) }
            } else {
              const keep = yield* typesMatch(me, chat, f.types)
              next = {
                ...f,
                include: others(f.include),
                pinned: others(f.pinned),
                exclude: keep ? [chat, ...others(f.exclude)] : others(f.exclude),
              }
            }
            const saved = clean(next)
            if (saved.include.length > MAX_FOLDER_CHATS || saved.exclude.length > MAX_FOLDER_CHATS)
              return yield* tooMany
            yield* write(id, saved)
            return { id, ...saved } satisfies Folder
          }),
        )
        yield* publish(me)
        return folder
      })

      const pin = Effect.fn("FolderService.pin")(function* (
        me: PersonId,
        folderId: FolderId | null,
        chat: ChatRef,
        pinned: boolean,
      ) {
        yield* locked(
          me,
          Effect.gen(function* () {
            const others = (cs: ReadonlyArray<ChatRef>) => cs.filter((c) => !sameChat(c, chat))
            if (folderId === null) {
              const pins = yield* loadPins(me)
              if (pinned) {
                yield* requireVisible(me, [chat])
                const next = [chat, ...others(pins)]
                if (next.length > MAX_PINNED)
                  return yield* new Invalid({ message: `You can pin at most ${MAX_PINNED} chats` })
                yield* sql`UPDATE people SET pinned_chats = ${JSON.stringify(next)}::jsonb WHERE id = ${me}`
              } else
                yield* sql`UPDATE people SET pinned_chats = ${JSON.stringify(others(pins))}::jsonb WHERE id = ${me}`
              return
            }
            const f = yield* findFolder(me, folderId)
            if (pinned) {
              yield* requireVisible(me, [chat])
              // A pin in a folder puts the chat in it.
              const next = clean({ ...f, pinned: [chat, ...others(f.pinned)], include: [chat, ...others(f.include)] })
              if (next.include.length > MAX_FOLDER_CHATS || next.pinned.length > MAX_FOLDER_CHATS) return yield* tooMany
              yield* write(folderId, next)
            } else yield* write(folderId, { ...f, pinned: others(f.pinned) })
          }),
        )
        return yield* publish(me)
      })

      const reorderPins = Effect.fn("FolderService.reorderPins")(function* (
        me: PersonId,
        folderId: FolderId | null,
        chats: ReadonlyArray<ChatRef>,
      ) {
        yield* locked(
          me,
          Effect.gen(function* () {
            const f = folderId === null ? null : yield* findFolder(me, folderId)
            // Compare with what I see: pins of chats I lost are hidden, and can't be asked for.
            const stored = f ? f.pinned : yield* loadPins(me)
            const seen = yield* visibleKeys(me, stored)
            const current = stored.filter((c) => seen.has(chatRefKey(c)))
            const next = uniq(chats)
            if (
              next.length !== chats.length ||
              next.length !== current.length ||
              current.some((c) => !next.some((n) => sameChat(n, c)))
            )
              return yield* new Invalid({ message: "List every pinned chat exactly once" })
            const kept = [...next, ...(yield* hiddenIn(stored))]
            if (f && folderId) yield* write(folderId, { ...f, pinned: kept })
            else yield* sql`UPDATE people SET pinned_chats = ${JSON.stringify(kept)}::jsonb WHERE id = ${me}`
          }),
        )
        return yield* publish(me)
      })

      /** A chat on my home list or a Room I can see, and the Group whose row shows it. */
      const requireNotifying = Effect.fnUntraced(function* (me: PersonId, chat: ChatRef) {
        if (chat._tag === "Conversation") {
          const [room] = yield* sql<{ groupId: GroupId }>`
            SELECT c.group_id FROM participants p JOIN conversations c ON c.id = p.conversation_id
            WHERE p.member_id = ${me} AND c.id = ${chat.id} AND c.kind = 'room'
              AND ${workspace.groupShown(sql`c.group_id`)}`.pipe(Effect.orDie)
          if (room) return room.groupId
        }
        yield* requireVisible(me, [chat])
        return chat._tag === "Group" ? chat.id : null
      })

      const publishRow = Effect.fnUntraced(function* (me: PersonId, chat: ChatRef, groupId: GroupId | null) {
        const row =
          groupId !== null
            ? yield* conversations.groupRow(me, groupId)
            : yield* conversations.conversationRow(me, chat.id as ConversationId)
        if (row) yield* events.publish([me], { _tag: "HomeRowUpserted", row })
      })

      const setLevel = Effect.fn("FolderService.setLevel")(function* (
        me: PersonId,
        chat: ChatRef,
        level: NotifyLevel | null,
      ) {
        const groupId = yield* requireNotifying(me, chat)
        const column = sql(chat._tag === "Group" ? "group_id" : "conversation_id")
        yield* (
          level === null
            ? sql`DELETE FROM chat_levels WHERE person_id = ${me} AND ${column} = ${chat.id}`
            : sql`INSERT INTO chat_levels (person_id, ${column}, level) VALUES (${me}, ${chat.id}, ${level})
                  ON CONFLICT (person_id, ${column}) DO UPDATE SET level = EXCLUDED.level`
        ).pipe(Effect.orDie)
        yield* publishRow(me, chat, groupId)
      })

      const mute = Effect.fn("FolderService.mute")(function* (me: PersonId, chat: ChatRef, until: number | null) {
        yield* requireMuteTime(until)
        const shownIn = yield* requireNotifying(me, chat)
        const [conversationId, groupId] = chat._tag === "Group" ? [null, chat.id] : [chat.id, null]
        if (until === null) {
          yield* (
            chat._tag === "Group"
              ? sql`DELETE FROM chat_mutes WHERE person_id = ${me} AND group_id = ${chat.id}`
              : sql`DELETE FROM chat_mutes WHERE person_id = ${me} AND conversation_id = ${chat.id}`
          ).pipe(Effect.orDie)
        } else if (chat._tag === "Group") {
          yield* sql`
            INSERT INTO chat_mutes (person_id, group_id, muted_until) VALUES (${me}, ${groupId}, ${until})
            ON CONFLICT (person_id, group_id) DO UPDATE SET muted_until = EXCLUDED.muted_until`.pipe(Effect.orDie)
        } else {
          yield* sql`
            INSERT INTO chat_mutes (person_id, conversation_id, muted_until) VALUES (${me}, ${conversationId}, ${until})
            ON CONFLICT (person_id, conversation_id) DO UPDATE SET muted_until = EXCLUDED.muted_until`.pipe(
            Effect.orDie,
          )
        }
        yield* publishRow(me, chat, shownIn)
      })

      return FolderService.of({ get, create, update, remove, reorder, setChat, pin, reorderPins, mute, setLevel })
    }),
  )
}

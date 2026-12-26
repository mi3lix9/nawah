// Chat folders, pins and mute (after Telegram's), for views on any platform. Pure, no DOM: which home rows a folder
// shows, in which order, its unread count, and the drafts the folder editor and suggestions start from.
import {
  type ChatRef,
  chatRefKey,
  FOLDER_NAME_MAX,
  type Folder,
  type FolderDraft,
  type FolderState,
  type FolderTypes,
  type HomeRow,
  isMuted,
  MAX_FOLDERS,
  MUTE_FOREVER,
  sameChat,
} from "@nawah/contracts"
import { contactIds } from "./contacts.ts"
import { rowCounts } from "./notify.ts"
import type { Store } from "./store.ts"

/** What `inFolder` needs besides the row and the folder. */
export interface FolderCtx {
  readonly now: number
  /** People in my Contacts (`contactIds`). */
  readonly contacts: ReadonlySet<string>
}

export const folderCtx = (store: Store, now: number): FolderCtx => ({ now, contacts: contactIds(store) })

/** The row as a folder names it: a whole Group, or a 1:1 or Bot chat. */
export const homeRowRef = (row: HomeRow): ChatRef =>
  row.type === "group" ? { _tag: "Group", id: row.group.id } : { _tag: "Conversation", id: row.conversation.id }

export const rowMuted = (row: HomeRow, now: number): boolean => isMuted(row.mutedUntil, now)

/** Unread rooms of a Group, or an unread chat. */
export const rowUnread = (row: HomeRow): boolean => (row.type === "group" ? row.unreadRooms > 0 : row.unread)

const hasRef = (list: ReadonlyArray<ChatRef>, ref: ChatRef) => list.some((c) => sameChat(c, ref))

/** Whether the row's kind is one the folder takes: Groups, Bot chats, or 1:1s with people in my Contacts or not. */
const matchesTypes = (row: HomeRow, types: FolderTypes, contacts: ReadonlySet<string>): boolean => {
  if (row.type === "group") return types.groups
  switch (row.conversation.kind) {
    case "bot-chat":
      return types.bots
    case "chat": {
      const other = row.members.people[0]
      const contact = other !== undefined && (other.person.contact !== null || contacts.has(other.person.id))
      return contact ? types.contacts : types.nonContacts
    }
    default:
      return false
  }
}

/**
 * Whether the row shows in the folder, Telegram's order: a pin always wins, then an explicit exclude; an explicit
 * include or a type match makes it a candidate; "Exclude read" then drops what has nothing unread and no @mention,
 * and "Exclude muted" what is muted.
 */
export const inFolder = (row: HomeRow, folder: FolderDraft, ctx: FolderCtx): boolean => {
  const ref = homeRowRef(row)
  if (hasRef(folder.pinned, ref)) return true
  if (hasRef(folder.exclude, ref)) return false
  if (!hasRef(folder.include, ref) && !matchesTypes(row, folder.types, ctx.contacts)) return false
  if (folder.excludeRead && !rowUnread(row) && !row.mentioned) return false
  if (folder.excludeMuted && rowMuted(row, ctx.now)) return false
  return true
}

export const folderById = (store: Store, id: string | null): Folder | null =>
  id === null ? null : (store.folders.folders.find((f) => f.id === id) ?? null)

/** The pins of a folder, or of All chats (null), top first. */
export const pinsOf = (store: Store, folderId: string | null): ReadonlyArray<ChatRef> =>
  folderById(store, folderId)?.pinned ?? (folderId === null ? store.folders.pinned : [])

export const isPinned = (store: Store, folderId: string | null, ref: ChatRef): boolean =>
  hasRef(pinsOf(store, folderId), ref)

/** One row of a folder's list: pinned ones carry the mark. */
export interface FolderRow {
  readonly row: HomeRow
  readonly pinned: boolean
}

/** The rows of a folder (or All chats, null; an unknown id is All chats too): pinned first in pin order, then the rest in home order. */
export const folderRows = (store: Store, folderId: string | null, now: number): ReadonlyArray<FolderRow> => {
  const folder = folderById(store, folderId)
  const pins = folder?.pinned ?? store.folders.pinned
  const ctx = folderCtx(store, now)
  const shown = folder ? store.home.filter((r) => inFolder(r, folder, ctx)) : store.home
  const byKey = new Map(shown.map((r) => [chatRefKey(homeRowRef(r)), r]))
  const pinnedKeys = new Set(pins.map(chatRefKey))
  const top = pins.flatMap((p) => {
    const row = byKey.get(chatRefKey(p))
    return row ? [{ row, pinned: true }] : []
  })
  const rest = shown.filter((r) => !pinnedKeys.has(chatRefKey(homeRowRef(r)))).map((row) => ({ row, pinned: false }))
  return [...top, ...rest]
}

/** The tab's badge: unread chats in the folder (All chats, null), at their level, muted ones not counted. */
export const folderUnread = (store: Store, folderId: string | null, now: number): number =>
  folderRows(store, folderId, now).filter(({ row }) => rowCounts(store, row, now)).length

/** The conversations a "Mark all as read" on the folder reads: its unread chats, and every unread room of its Groups. */
export const unreadConversationIds = (store: Store, folderId: string | null, now: number): ReadonlyArray<string> =>
  folderRows(store, folderId, now).flatMap(({ row }) => {
    if (row.type === "conversation") return row.unread ? [row.conversation.id] : []
    const view = store.groups[row.group.id]
    if (view) return view.rooms.filter((r) => r.unread).map((r) => r.room.conversationId)
    return row.unreadRooms > 0 && row.singleRoomConversationId ? [row.singleRoomConversationId] : []
  })

// ---- reducers -------------------------------------------------------------------------------------------

/** `folders.get`, a `FoldersChanged`, or what `folders.pin` answered. */
export const applyFolders = (store: Store, folders: FolderState): Store => ({ ...store, folders })

/** One folder as `folders.create`, `update` or `setChat` answered it: replaced, or added at the end. */
export const applyFolder = (store: Store, folder: Folder): Store => {
  const list = store.folders.folders
  const at = list.findIndex((f) => f.id === folder.id)
  const folders = at >= 0 ? list.map((f, i) => (i === at ? folder : f)) : [...list, folder]
  return { ...store, folders: { ...store.folders, folders } }
}

export const dropFolder = (store: Store, id: string): Store => ({
  ...store,
  folders: { ...store.folders, folders: store.folders.folders.filter((f) => f.id !== id) },
})

/** Folders in a new order (ids not given keep their place after). */
export const reorderFolders = (store: Store, ids: ReadonlyArray<string>): Store => {
  const byId = new Map(store.folders.folders.map((f) => [f.id as string, f]))
  const first = ids.flatMap((id) => byId.get(id) ?? [])
  const rest = store.folders.folders.filter((f) => !ids.includes(f.id))
  return { ...store, folders: { ...store.folders, folders: [...first, ...rest] } }
}

/** Mute (or unmute, null) a row on this device before the server's HomeRowUpserted. */
export const setRowMuted = (store: Store, ref: ChatRef, until: number | null): Store => ({
  ...store,
  home: store.home.map((row) => (sameChat(homeRowRef(row), ref) ? { ...row, mutedUntil: until } : row)),
})

// ---- mute -----------------------------------------------------------------------------------------------

export type MuteFor = "1h" | "8h" | "1d" | "7d" | "forever"
export const MUTE_CHOICES: ReadonlyArray<MuteFor> = ["1h", "8h", "1d", "7d", "forever"]

const HOUR = 3_600_000
const MUTE_MS: Record<Exclude<MuteFor, "forever">, number> = {
  "1h": HOUR,
  "8h": 8 * HOUR,
  "1d": 24 * HOUR,
  "7d": 7 * 24 * HOUR,
}

/** `chats.mute`'s `until` for a choice. */
export const muteUntil = (choice: MuteFor, now: number): number =>
  choice === "forever" ? MUTE_FOREVER : now + MUTE_MS[choice]

// ---- drafts ---------------------------------------------------------------------------------------------

export const NO_TYPES: FolderTypes = {
  contacts: false,
  nonContacts: false,
  groups: false,
  bots: false,
  channels: false,
}

export const emptyDraft = (name = ""): FolderDraft => ({
  name,
  emoji: null,
  types: NO_TYPES,
  include: [],
  exclude: [],
  excludeRead: false,
  excludeMuted: false,
  pinned: [],
  channels: [],
})

export const draftOf = (f: Folder): FolderDraft => {
  const { id: _, ...draft } = f
  return draft
}

export type SuggestedFolder = "unread" | "people" | "groups" | "bots"
export const SUGGESTED_FOLDERS: ReadonlyArray<SuggestedFolder> = ["unread", "people", "groups", "bots"]

const ALL_TYPES: FolderTypes = { contacts: true, nonContacts: true, groups: true, bots: true, channels: true }

/** A suggestion's folder, named in the current language by the caller. */
export const suggestedDraft = (s: SuggestedFolder, name: string): FolderDraft => {
  const base = emptyDraft(name)
  switch (s) {
    case "unread":
      return { ...base, emoji: "🔵", types: ALL_TYPES, excludeRead: true }
    case "people":
      return { ...base, emoji: "👤", types: { ...NO_TYPES, contacts: true, nonContacts: true } }
    case "groups":
      return { ...base, emoji: "👥", types: { ...NO_TYPES, groups: true } }
    case "bots":
      return { ...base, emoji: "🤖", types: { ...NO_TYPES, bots: true } }
  }
}

/** Suggestions I don't already have a folder of the same name for (case and spaces aside). */
export const openSuggestions = <S extends string>(
  store: Store,
  named: ReadonlyArray<readonly [S, string]>,
): ReadonlyArray<readonly [S, string]> => {
  const have = new Set(store.folders.folders.map((f) => f.name.trim().toLowerCase()))
  return named.filter(([, name]) => !have.has(name.trim().toLowerCase()))
}

export const canCreateFolder = (store: Store) => store.folders.folders.length < MAX_FOLDERS

/** What is wrong with a draft, as a message key, or null when it can be saved. */
export type DraftProblem = "folders.nameMissing" | "folders.nameLong" | "folders.nameSpaces" | "folders.empty"

export const draftProblem = (d: FolderDraft): DraftProblem | null => {
  const name = d.name
  if (name.trim() === "") return "folders.nameMissing"
  if ([...name].length > FOLDER_NAME_MAX) return "folders.nameLong"
  if (name !== name.trim()) return "folders.nameSpaces"
  const anyType = d.types.contacts || d.types.nonContacts || d.types.groups || d.types.bots || d.types.channels
  if (!anyType && d.include.length === 0 && d.pinned.length === 0 && d.channels.length === 0) return "folders.empty"
  return null
}

/** The draft as `folders.create`/`update` takes it: the name trimmed. */
export const cleanDraft = (d: FolderDraft): FolderDraft => ({ ...d, name: d.name.trim() })

/** Adds or removes one chat from a list. */
export const toggleRef = (list: ReadonlyArray<ChatRef>, ref: ChatRef): ReadonlyArray<ChatRef> =>
  hasRef(list, ref) ? list.filter((c) => !sameChat(c, ref)) : [...list, ref]

/** Moves an item from one index to another. */
export const moveItem = <A>(list: ReadonlyArray<A>, from: number, to: number): ReadonlyArray<A> => {
  if (from === to || from < 0 || from >= list.length) return list
  const next = [...list]
  const [x] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, x!)
  return next
}

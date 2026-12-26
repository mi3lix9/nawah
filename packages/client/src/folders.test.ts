import { type Folder, type HomeRow, MUTE_FOREVER } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  applyFolder,
  draftProblem,
  emptyDraft,
  folderRows,
  folderUnread,
  inFolder,
  moveItem,
  muteUntil,
  NO_TYPES,
  openSuggestions,
  reorderFolders,
  setRowMuted,
  suggestedDraft,
  unreadConversationIds,
} from "./folders.ts"
import { applyLive } from "./live.ts"
import { unreadConversations } from "./select.ts"
import { emptyStore, type Store } from "./store.ts"

const NOW = 1_000_000

const chat = (
  id: string,
  o: {
    kind?: string
    personId?: string
    contact?: boolean
    unread?: boolean
    mentioned?: boolean
    muted?: number | null
  } = {},
) =>
  ({
    type: "conversation",
    conversation: { id, kind: o.kind ?? "chat", createdAt: 0 },
    members: {
      people:
        o.kind === "bot-chat"
          ? []
          : [{ person: { id: o.personId ?? `p_${id}`, contact: o.contact ? { name: null } : null } }],
      bots: [],
      guests: [],
      former: [],
    },
    lastMessage: null,
    unread: o.unread ?? false,
    level: "all",
    mentioned: o.mentioned ?? false,
    mutedUntil: o.muted ?? null,
  }) as unknown as HomeRow

const group = (id: string, o: { unreadRooms?: number; muted?: number | null } = {}) =>
  ({
    type: "group",
    group: { id, name: id },
    unreadRooms: o.unreadRooms ?? 0,
    // As a server from before levels decodes.
    level: "all",
    badgeRooms: null,
    roomNotify: [],
    mentioned: false,
    singleRoomConversationId: null,
    lastActivityAt: 0,
    mutedUntil: o.muted ?? null,
  }) as unknown as HomeRow

const C = (id: string) => ({ _tag: "Conversation" as const, id: id as never })
const G = (id: string) => ({ _tag: "Group" as const, id: id as never })
const ctx = { now: NOW, contacts: new Set<string>() }

const folder = (over: Partial<Folder> = {}): Folder => ({ id: "fo_1" as never, ...emptyDraft("Work"), ...over })

describe("inFolder", () => {
  it("takes rows by type: contacts, not contacts, groups, Bots", () => {
    const f = folder({ types: { ...NO_TYPES, contacts: true } })
    assert.isTrue(inFolder(chat("c1", { contact: true }), f, ctx))
    assert.isFalse(inFolder(chat("c2"), f, ctx))
    assert.isTrue(inFolder(chat("c2"), folder({ types: { ...NO_TYPES, nonContacts: true } }), ctx))
    assert.isTrue(inFolder(group("g1"), folder({ types: { ...NO_TYPES, groups: true } }), ctx))
    assert.isFalse(inFolder(group("g1"), f, ctx))
    assert.isTrue(inFolder(chat("b1", { kind: "bot-chat" }), folder({ types: { ...NO_TYPES, bots: true } }), ctx))
  })
  it("knows a contact from the loaded Contacts list too", () => {
    const f = folder({ types: { ...NO_TYPES, contacts: true } })
    assert.isTrue(inFolder(chat("c1", { personId: "p_x" }), f, { now: NOW, contacts: new Set(["p_x"]) }))
  })
  it("an explicit include adds a chat whatever its type; an exclude removes one", () => {
    assert.isTrue(inFolder(chat("c1"), folder({ include: [C("c1")] }), ctx))
    assert.isFalse(inFolder(group("g1"), folder({ types: { ...NO_TYPES, groups: true }, exclude: [G("g1")] }), ctx))
    // A Group ref is not a conversation ref of the same id.
    assert.isFalse(inFolder(chat("g1"), folder({ include: [G("g1")] }), ctx))
  })
  it("a pin wins over an exclude and over the read and muted rules", () => {
    const f = folder({ exclude: [C("c1")], pinned: [C("c1")], excludeRead: true, excludeMuted: true })
    assert.isTrue(inFolder(chat("c1", { muted: MUTE_FOREVER }), f, ctx))
  })
  it("Exclude read drops what has nothing unread and no mention; Exclude muted drops muted rows", () => {
    const f = folder({ include: [C("a"), C("b"), C("c"), G("g")], excludeRead: true })
    assert.isFalse(inFolder(chat("a"), f, ctx))
    assert.isTrue(inFolder(chat("b", { unread: true }), f, ctx))
    assert.isTrue(inFolder(chat("c", { mentioned: true }), f, ctx))
    assert.isTrue(inFolder(group("g", { unreadRooms: 2 }), f, ctx))
    const m = folder({ include: [C("a"), C("b")], excludeMuted: true })
    assert.isFalse(inFolder(chat("a", { muted: NOW + 1 }), m, ctx))
    // A mute that ended counts as not muted.
    assert.isTrue(inFolder(chat("b", { muted: NOW - 1 }), m, ctx))
  })
})

describe("folderRows", () => {
  const home = [chat("a", { unread: true }), group("g", { unreadRooms: 1 }), chat("b"), chat("c", { kind: "bot-chat" })]
  const work = folder({ types: { ...NO_TYPES, bots: true }, include: [C("a"), C("b")], pinned: [C("b")] })
  const store: Store = { ...emptyStore, home, folders: { folders: [work], pinned: [G("g"), C("c")] } }
  const keys = (rows: ReturnType<typeof folderRows>) =>
    rows.map(({ row, pinned }) => `${row.type === "group" ? row.group.id : row.conversation.id}${pinned ? "*" : ""}`)
  it("All chats: its pins first in pin order, then home order", () => {
    assert.deepStrictEqual(keys(folderRows(store, null, NOW)), ["g*", "c*", "a", "b"])
  })
  it("a folder: its own pins first, then its rows; an unknown id is All chats", () => {
    assert.deepStrictEqual(keys(folderRows(store, "fo_1", NOW)), ["b*", "a", "c"])
    assert.deepStrictEqual(keys(folderRows(store, "fo_gone", NOW)), keys(folderRows(store, null, NOW)))
  })
  it("a pin of a chat no longer in the home list is skipped", () => {
    const s = { ...store, folders: { ...store.folders, pinned: [C("zzz"), C("b")] } }
    assert.deepStrictEqual(keys(folderRows(s, null, NOW)), ["b*", "a", "g", "c"])
  })
})

describe("unread counts", () => {
  const home = [
    chat("a", { unread: true }),
    chat("b", { unread: true, muted: MUTE_FOREVER }),
    group("g", { unreadRooms: 3 }),
    group("h", { unreadRooms: 1, muted: NOW + 10 }),
    chat("c"),
  ]
  const store: Store = {
    ...emptyStore,
    home,
    folders: { folders: [folder({ include: [C("a"), C("b"), C("c")] })], pinned: [] },
  }
  it("a tab counts unread chats in it, muted ones not", () => {
    assert.strictEqual(folderUnread(store, null, NOW), 2)
    assert.strictEqual(folderUnread(store, "fo_1", NOW), 1)
  })
  it("the Chats tab badge ignores muted chats", () => {
    assert.strictEqual(unreadConversations(store, NOW), 2)
    // Once the mute ends it counts again.
    assert.strictEqual(unreadConversations(store, NOW + 20), 3)
  })
  it("Mark all as read reads the folder's unread chats", () => {
    assert.deepStrictEqual(unreadConversationIds(store, "fo_1", NOW), ["a", "b"])
  })
})

describe("reducers", () => {
  it("FoldersChanged replaces my folders", () => {
    const state = { folders: [folder()], pinned: [C("a")] }
    const next = applyLive(emptyStore, { _tag: "FoldersChanged", state }, { openConversationId: null })
    assert.deepStrictEqual(next.folders, state)
  })
  it("a saved folder replaces its old copy, a new one goes last", () => {
    const s = applyFolder(emptyStore, folder())
    const renamed = applyFolder(s, folder({ name: "Job" }))
    assert.deepStrictEqual(
      renamed.folders.folders.map((f) => f.name),
      ["Job"],
    )
    const two = applyFolder(renamed, folder({ id: "fo_2" as never, name: "Home" }))
    assert.deepStrictEqual(
      reorderFolders(two, ["fo_2", "fo_1"]).folders.folders.map((f) => f.id),
      ["fo_2", "fo_1"],
    )
  })
  it("setRowMuted mutes one row on this device", () => {
    const s = setRowMuted({ ...emptyStore, home: [chat("a"), group("a")] }, G("a"), 99)
    assert.deepStrictEqual(
      s.home.map((r) => r.mutedUntil),
      [null, 99],
    )
  })
})

describe("drafts", () => {
  it("names that can't be saved", () => {
    const ok = { ...emptyDraft("Work"), types: { ...NO_TYPES, groups: true } }
    assert.isNull(draftProblem(ok))
    assert.strictEqual(draftProblem({ ...ok, name: "  " }), "folders.nameMissing")
    assert.strictEqual(draftProblem({ ...ok, name: "A very long name" }), "folders.nameLong")
    assert.strictEqual(draftProblem({ ...ok, name: " Work" }), "folders.nameSpaces")
    assert.strictEqual(draftProblem(emptyDraft("Work")), "folders.empty")
    assert.isNull(draftProblem({ ...emptyDraft("Work"), include: [C("a")] }))
  })
  it("suggestions: Unread takes every type without read chats; one I already have is hidden", () => {
    const unread = suggestedDraft("unread", "Unread")
    assert.isTrue(unread.excludeRead)
    assert.deepStrictEqual(unread.types, {
      contacts: true,
      nonContacts: true,
      groups: true,
      bots: true,
      channels: true,
    })
    assert.deepStrictEqual(suggestedDraft("people", "People").types, { ...NO_TYPES, contacts: true, nonContacts: true })
    const store = { ...emptyStore, folders: { folders: [folder({ name: "bots" })], pinned: [] } }
    assert.deepStrictEqual(
      openSuggestions(store, [
        ["unread", "Unread"],
        ["bots", "Bots"],
      ]).map(([s]) => s),
      ["unread"],
    )
  })
  it("mute choices and moving items", () => {
    assert.strictEqual(muteUntil("8h", NOW), NOW + 8 * 3_600_000)
    assert.strictEqual(muteUntil("forever", NOW), MUTE_FOREVER)
    assert.deepStrictEqual(moveItem(["a", "b", "c"], 0, 2), ["b", "c", "a"])
    assert.deepStrictEqual(moveItem(["a", "b", "c"], 2, 0), ["c", "a", "b"])
  })
})

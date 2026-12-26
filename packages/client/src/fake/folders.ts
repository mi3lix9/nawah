// The fake server's chat folders, pins and mute: the same rules as `folders.*` and `chats.mute` on the server.
import {
  type ChatRef,
  chatRefKey,
  type Folder,
  type FolderDraft,
  type FolderId,
  type FolderState,
  MAX_FOLDER_CHATS,
  MAX_FOLDERS,
  MAX_PINNED,
  sameChat,
} from "@nawah/contracts"
import type { FakeDb } from "./db.ts"
import { FakeError } from "./db.ts"

const has = (list: ReadonlyArray<ChatRef>, c: ChatRef) => list.some((x) => sameChat(x, c))
const without = (list: ReadonlyArray<ChatRef>, c: ChatRef) => list.filter((x) => !sameChat(x, c))

export class FakeFolders {
  folders: Array<Folder> = []
  pinned: Array<ChatRef> = []
  /** chatRefKey → muted until. */
  readonly muted = new Map<string, number>()

  constructor(private readonly db: FakeDb) {}

  get state(): FolderState {
    return { folders: [...this.folders], pinned: [...this.pinned] }
  }

  mutedUntil(c: ChatRef): number | null {
    return this.muted.get(chatRefKey(c)) ?? null
  }

  private changed() {
    this.db.emit({ _tag: "FoldersChanged", state: this.state })
  }

  /** I can see the chat: it is one of my home rows. */
  requireChat(c: ChatRef) {
    const ok = this.db
      .homeRows()
      .some((r) => (r.type === "group" ? c._tag === "Group" && r.group.id === c.id : r.conversation.id === c.id))
    if (!ok) throw new FakeError("Invalid", "You can't add that chat")
  }

  private requireDraft(d: FolderDraft) {
    for (const list of [d.include, d.exclude, d.pinned]) {
      if (list.length > MAX_FOLDER_CHATS) throw new FakeError("Invalid", `At most ${MAX_FOLDER_CHATS} chats`)
      list.forEach((c) => this.requireChat(c))
    }
    if (d.channels.length > MAX_FOLDER_CHATS) throw new FakeError("Invalid", `At most ${MAX_FOLDER_CHATS} channels`)
    for (const c of d.channels) {
      const ch = this.db.channels.channels.get(c.channelId)
      if (!ch || !this.db.channels.mine(c.channelId)) throw new FakeError("Invalid", "You can't add that channel")
      if (c.topicIds?.some((t) => !ch.topics.some((x) => x.id === t))) throw new FakeError("Invalid", "Unknown topic")
    }
  }

  private find(id: string) {
    const at = this.folders.findIndex((f) => f.id === id)
    if (at < 0) throw new FakeError("NotFound", "folder")
    return at
  }

  create(draft: FolderDraft): Folder {
    if (this.folders.length >= MAX_FOLDERS) throw new FakeError("Invalid", `At most ${MAX_FOLDERS} folders`)
    this.requireDraft(draft)
    const folder: Folder = { id: this.db.nextId("fo") as FolderId, ...draft }
    this.folders.push(folder)
    this.changed()
    return folder
  }

  update(id: string, draft: FolderDraft): Folder {
    const at = this.find(id)
    this.requireDraft(draft)
    const folder: Folder = { id: this.folders[at]!.id, ...draft }
    this.folders[at] = folder
    this.changed()
    return folder
  }

  remove(id: string) {
    this.folders.splice(this.find(id), 1)
    this.changed()
  }

  reorder(ids: ReadonlyArray<string>) {
    if (ids.length !== this.folders.length || new Set(ids).size !== ids.length)
      throw new FakeError("Invalid", "Every folder, once each")
    this.folders = ids.map((id) => this.folders[this.find(id)]!)
    this.changed()
  }

  setChat(id: string, chat: ChatRef, member: boolean): Folder {
    const at = this.find(id)
    this.requireChat(chat)
    const f = this.folders[at]!
    const next: Folder = member
      ? { ...f, include: has(f.include, chat) ? f.include : [...f.include, chat], exclude: without(f.exclude, chat) }
      : {
          ...f,
          include: without(f.include, chat),
          exclude: has(f.exclude, chat) ? f.exclude : [...f.exclude, chat],
          pinned: without(f.pinned, chat),
        }
    if (next.include.length > MAX_FOLDER_CHATS || next.exclude.length > MAX_FOLDER_CHATS)
      throw new FakeError("Invalid", `At most ${MAX_FOLDER_CHATS} chats`)
    this.folders[at] = next
    this.changed()
    return next
  }

  pin(folderId: string | null, chat: ChatRef, pinned: boolean): FolderState {
    this.requireChat(chat)
    if (folderId === null) {
      if (pinned && !has(this.pinned, chat) && this.pinned.length >= MAX_PINNED)
        throw new FakeError("Invalid", `At most ${MAX_PINNED} pinned chats`)
      this.pinned = pinned
        ? has(this.pinned, chat)
          ? this.pinned
          : [...this.pinned, chat]
        : without(this.pinned, chat)
    } else {
      const at = this.find(folderId)
      const f = this.folders[at]!
      if (pinned && !has(f.pinned, chat) && f.pinned.length >= MAX_FOLDER_CHATS)
        throw new FakeError("Invalid", `At most ${MAX_FOLDER_CHATS} pinned chats`)
      this.folders[at] = {
        ...f,
        pinned: pinned ? (has(f.pinned, chat) ? f.pinned : [...f.pinned, chat]) : without(f.pinned, chat),
      }
    }
    this.changed()
    return this.state
  }

  reorderPins(folderId: string | null, chats: ReadonlyArray<ChatRef>): FolderState {
    const now = folderId === null ? this.pinned : this.folders[this.find(folderId)]!.pinned
    if (chats.length !== now.length || !chats.every((c) => has(now, c)))
      throw new FakeError("Invalid", "Every pinned chat, once each")
    if (folderId === null) this.pinned = [...chats]
    else {
      const at = this.find(folderId)
      this.folders[at] = { ...this.folders[at]!, pinned: [...chats] }
    }
    this.changed()
    return this.state
  }

  mute(chat: ChatRef, until: number | null) {
    const groupId = this.db.chats.groupOfRoom(chat)
    if (groupId === null) this.requireChat(chat)
    if (until === null || until <= this.db.now()) this.muted.delete(chatRefKey(chat))
    else this.muted.set(chatRefKey(chat), until)
    this.db.emitHomeRow(groupId === null ? chat : { _tag: "Group", id: groupId })
  }
}

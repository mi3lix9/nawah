// The chat list of the last visit, kept on the device: the app opens with it at once, and without a connection. It
// goes with the account (sign-out, another server). Bounded, as storage is: the newest chats, and a page of a few.
import { type ConversationView, emptyStore, type GroupView, sortHome, Store } from "@nawah/client"
import { Option, Schema } from "effect"
import type { Server } from "./server.ts"

export interface Prefs {
  readonly read: (key: string) => string | null
  /** False when it couldn't be written. */
  readonly write: (key: string, value: string | null) => boolean
}

const KEY = "saved"
const MAX_ROWS = 200
const MAX_PAGES = 12
const PAGE = 20
/** Of a longer member list only I and the first ones are kept. */
const MAX_MEMBERS = 50
/** Older than this it says too little to show anyone. */
export const MAX_AGE_MS = 30 * 86_400_000

const f = Store.fields
const Kept = Schema.Struct({
  me: f.me,
  myServer: f.myServer,
  home: f.home,
  groups: f.groups,
  conversations: f.conversations,
  messages: f.messages,
  inbox: f.inbox,
  bots: f.bots,
  contacts: f.contacts,
  privacy: f.privacy,
  blocked: f.blocked,
  folders: f.folders,
  channels: f.channels,
  feedPrefs: f.feedPrefs,
})
const Saved = Schema.fromJsonString(
  Schema.Struct({ url: Schema.String, person: Schema.String, at: Schema.Number, store: Kept }),
)

const urlOf = (server: Server | null) => (server?.kind === "real" ? server.url : null)
const only = <A>(all: Readonly<Record<string, A>>, ids: ReadonlySet<string>, to: (a: A) => A = (a) => a) =>
  Object.fromEntries(Object.entries(all).flatMap(([id, a]) => (ids.has(id) ? [[id, to(a)]] : [])))

/** A Group with a long member list: some of it, marked as not all (`isCapped`), so nobody counts what is here. */
const fewMembers = (view: GroupView, me: string): GroupView =>
  view.members.length <= MAX_MEMBERS
    ? view
    : {
        ...view,
        capped: true,
        members: [
          ...view.members.filter((m) => m.memberId === me),
          ...view.members.filter((m) => m.memberId !== me).slice(0, MAX_MEMBERS - 1),
        ],
      }
const fewPeople = (view: ConversationView): ConversationView => ({
  ...view,
  members: {
    ...view.members,
    people: view.members.people.slice(0, MAX_MEMBERS),
    former: view.members.former.slice(0, MAX_MEMBERS),
  },
})

/** Keeps what the list needs of `store`; nothing until it has loaded once. */
export const saveStore = (prefs: Prefs, server: Server | null, store: Store) => {
  const url = urlOf(server)
  if (url === null || store.me === null) return
  const me = store.me.person.id as string
  const home = sortHome(store.home).slice(0, MAX_ROWS)
  const chats = new Set(
    home
      .flatMap((r) => (r.type === "conversation" ? [r.conversation.id as string] : (r.singleRoomConversationId ?? [])))
      .filter((id) => store.messages[id] !== undefined)
      .slice(0, MAX_PAGES),
  )
  const kept = {
    ...store,
    home,
    groups: only(store.groups, new Set(home.flatMap((r) => (r.type === "group" ? [r.group.id as string] : []))), (g) =>
      fewMembers(g, me),
    ),
    conversations: only(store.conversations, chats, fewPeople),
    messages: only(store.messages, chats, (page) => page.slice(-PAGE)),
  }
  const text = Schema.encodeOption(Saved)({ url, person: me, at: Date.now(), store: kept })
  // What can't be written takes the older copy with it: that one is of a day that is over.
  if (Option.isNone(text) || !prefs.write(KEY, text.value)) forgetStore(prefs)
}

/** What was kept of `server`; null when there is nothing, it is another person's (`person`: whose it must be) or too
 *  old, or this version can't read it. */
export const readStore = (
  prefs: Prefs,
  server: Server | null,
  person: string | null = null,
  now: number = Date.now(),
): Store | null => {
  const url = urlOf(server)
  const text = url === null ? null : prefs.read(KEY)
  if (text === null) return null
  const read = Schema.decodeUnknownOption(Saved)(text)
  if (Option.isNone(read)) return null
  const saved = read.value
  return saved.url === url &&
    saved.store.me?.person.id === saved.person &&
    (person === null || saved.person === person) &&
    now - saved.at <= MAX_AGE_MS
    ? { ...emptyStore, ...saved.store }
    : null
}

export const forgetStore = (prefs: Prefs) => void prefs.write(KEY, null)

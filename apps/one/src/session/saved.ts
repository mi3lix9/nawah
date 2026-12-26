// The chat list of the last visit, kept on the device: the app opens with it at once, and without a connection. It
// goes with the account (sign-out, another server). Bounded, as storage is: the newest chats, and a page of a few.
import { emptyStore, sortHome, Store } from "@nawah/client"
import { Option, Schema } from "effect"
import type { Server } from "./server.ts"

export interface Prefs {
  readonly read: (key: string) => string | null
  readonly write: (key: string, value: string | null) => void
}

const KEY = "saved"
const MAX_ROWS = 200
const MAX_PAGES = 12
const PAGE = 20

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
const Saved = Schema.fromJsonString(Schema.Struct({ url: Schema.String, store: Kept }))

const urlOf = (server: Server | null) => (server?.kind === "real" ? server.url : null)
const only = <A>(all: Readonly<Record<string, A>>, ids: ReadonlySet<string>, to: (a: A) => A = (a) => a) =>
  Object.fromEntries(Object.entries(all).flatMap(([id, a]) => (ids.has(id) ? [[id, to(a)]] : [])))

/** Keeps what the list needs of `store`; nothing until it has loaded once. */
export const saveStore = (prefs: Prefs, server: Server | null, store: Store) => {
  const url = urlOf(server)
  if (url === null || store.me === null) return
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
    groups: only(store.groups, new Set(home.flatMap((r) => (r.type === "group" ? [r.group.id as string] : [])))),
    conversations: only(store.conversations, chats),
    messages: only(store.messages, chats, (page) => page.slice(-PAGE)),
  }
  // What can't be written is left out: the list of the visit before is still better than none.
  const text = Schema.encodeOption(Saved)({ url, store: kept })
  if (Option.isSome(text)) prefs.write(KEY, text.value)
}

/** What was kept of `server`; null when there is nothing, or this version can't read it. */
export const readStore = (prefs: Prefs, server: Server | null): Store | null => {
  const url = urlOf(server)
  const text = url === null ? null : prefs.read(KEY)
  if (text === null) return null
  const saved = Schema.decodeUnknownOption(Saved)(text)
  return Option.isSome(saved) && saved.value.url === url && saved.value.store.me !== null
    ? { ...emptyStore, ...saved.value.store }
    : null
}

export const forgetStore = (prefs: Prefs) => prefs.write(KEY, null)

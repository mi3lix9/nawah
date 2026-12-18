// Cross-pane UI state that apps/web keeps in `Model.ui` (apps/web/src/app/model.ts). State one screen owns stays in
// that screen's useState; only what several panes read lives here. Feature agents add fields as they port.
import { parseRecent } from "@nawah/client"
import { DEFAULT_THEME, type NawahTheme, parseTheme, type ThemeMode } from "@nawah/ui/theme"
import { Option } from "effect"
import { useSyncExternalStore } from "react"
import { readPref, writePref } from "../session/storage.ts"

/** The open sheet or dialog (web `Sheet`): what it is about. Its form fields are the sheet's own state. */
export type Sheet =
  | { readonly _tag: "AddMembers"; readonly groupId: string }
  | { readonly _tag: "AddRoom"; readonly groupId: string }
  /** `fromGroup`: Back returns to Group settings. */
  | { readonly _tag: "RoomSettings"; readonly groupId: string; readonly roomId: string; readonly fromGroup: boolean }
  | { readonly _tag: "DeleteRoom"; readonly groupId: string; readonly roomId: string; readonly name: string }
  | { readonly _tag: "RemoveMember"; readonly groupId: string; readonly memberId: string; readonly name: string }
  /** `sectionId` null: a new section. */
  | {
      readonly _tag: "SectionSettings"
      readonly groupId: string
      readonly sectionId: string | null
      readonly fromGroup: boolean
    }
  | { readonly _tag: "GroupSettings"; readonly groupId: string; readonly tab?: "members" | "rooms" }
  | { readonly _tag: "BotSettings"; readonly botId: string }
  | { readonly _tag: "ConfirmRevoke"; readonly connectorId: string; readonly name: string }
  | { readonly _tag: "Status" }
  /** A photo, full size; `key` is its `photoKey`. */
  | { readonly _tag: "PhotoView"; readonly key: string; readonly name: string }
  | { readonly _tag: "ChangePassword" }
  | { readonly _tag: "DeleteThread"; readonly rootId: string }
  /** A person's or Bot's profile. */
  | { readonly _tag: "Profile"; readonly id: string }
  /** A Bot's HTML page (a "bot-html" message), full screen. */
  | { readonly _tag: "HtmlPage"; readonly messageId: string; readonly title: string }
  | { readonly _tag: "DeleteMessages"; readonly ids: ReadonlyArray<string> }
  /** Pick a Chat or Room to forward `ids` to (oldest first). */
  | { readonly _tag: "Forward"; readonly ids: ReadonlyArray<string> }

export interface Ui {
  readonly sheet: Sheet | null
  /** The conversation or Group id in the route that the server says doesn't exist for me (shows Not found). */
  readonly missing: string | null
  /** The New dialog (Chat, Group or Bot). */
  readonly newOpen: boolean
  /** Composer drafts by key: a conversation id, or `t:<rootId>` for a thread. */
  readonly drafts: Readonly<Record<string, string>>
  /** The open thread's root message (desktop: the thread panel; native: the pushed thread screen). */
  readonly threadRootId: string | null
  /** Select messages: the pane, `where` it runs (conversation or thread root) and what's picked, in pick order. */
  readonly selecting: {
    readonly pane: "main" | "thread"
    readonly where: string
    readonly ids: ReadonlyArray<string>
  } | null
  /** Persisted per device (`nawah.<key>` in localStorage). */
  readonly listWidth: number
  readonly listPinned: boolean
  /** The chat list kept open beside a multi-room Group's rooms (this session only; closed by default). */
  readonly groupListOpen: boolean
  readonly membersOpen: boolean
  readonly recentEmoji: ReadonlyArray<string>
  readonly theme: ThemeMode
  readonly chatTheme: NawahTheme
  /** This device's wallpaper photo (a JPEG data URL), shown instead of the theme's wallpaper. */
  readonly wallpaperImage: string | null
}

const themePref = readPref("theme")
const wallpaperPref = readPref("chatWallpaper.image")

let state: Ui = {
  sheet: null,
  missing: null,
  newOpen: false,
  drafts: {},
  threadRootId: null,
  selecting: null,
  listWidth: Number(readPref("listWidth")) || 340,
  listPinned: readPref("listPinned") === "1",
  groupListOpen: false,
  membersOpen: readPref("membersOpen") !== "0",
  recentEmoji: parseRecent(readPref("emoji.recent")),
  theme: themePref === "light" || themePref === "dark" ? themePref : "system",
  chatTheme: Option.getOrElse(parseTheme(readPref("chatTheme") ?? ""), () => DEFAULT_THEME),
  wallpaperImage: wallpaperPref?.startsWith("data:image/") ? wallpaperPref : null,
}

/** Fields kept on this device, with their localStorage key and encoding. */
const persisted: { readonly [K in keyof Ui]?: readonly [string, (v: Ui[K]) => string | null] } = {
  listWidth: ["listWidth", String],
  listPinned: ["listPinned", (v) => (v ? "1" : "0")],
  membersOpen: ["membersOpen", (v) => (v ? "1" : "0")],
  recentEmoji: ["emoji.recent", (v) => JSON.stringify(v)],
  theme: ["theme", (v) => v],
  chatTheme: ["chatTheme", (v) => JSON.stringify(v)],
  wallpaperImage: ["chatWallpaper.image", (v) => v],
}

const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const getUi = () => state

/** Merges a patch (or the patch `f` returns) and saves the persisted fields it changed. */
export const setUi = (patch: Partial<Ui> | ((ui: Ui) => Partial<Ui>)) => {
  const p = typeof patch === "function" ? patch(state) : patch
  const next = { ...state, ...p }
  for (const k of Object.keys(p) as Array<keyof Ui>) {
    const entry = persisted[k] as readonly [string, (v: unknown) => string | null] | undefined
    if (entry && next[k] !== state[k]) writePref(entry[0], entry[1](next[k]))
  }
  state = next
  listeners.forEach((l) => l())
}

/** A slice of the UI state; re-renders when it changes (return a stored value or a primitive, not a new object). */
export const useUi = <A>(select: (ui: Ui) => A): A => useSyncExternalStore(subscribe, () => select(state))

export const openSheet = (sheet: Sheet | null) => setUi({ sheet })
export const setDraft = (key: string, text: string) => setUi((u) => ({ drafts: { ...u.drafts, [key]: text } }))

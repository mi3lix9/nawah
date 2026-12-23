// Bot settings have no Save button: each change goes out at once, and the header says how that went. This is one
// Bot's line of saves (`makeSaver`), that state, and text fields that save when left.
import {
  type BotPatch,
  makeSaver,
  type PlacePatch,
  placesOf,
  type Save,
  type SaveBot,
  saveBotEdit,
  savePlaceEdit,
  withPlace,
} from "@nawah/client"
import type { Bot, BotGroupPlace } from "@nawah/contracts"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { onForgetAccount } from "../../../session/account.ts"
import { useSession } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { useToast } from "../../../ui/index.ts"
import { withBot } from "../../agents/data.ts"

// ---- "Saving…", "Saved", "Not saved" --------------------------------------------------------------------------

export type SaveState = "idle" | "saving" | "saved" | "failed"

const states = new Map<string, { going: number; failed: boolean; shown: SaveState }>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

/** Counts a save of this Bot in the header (a toast says why one failed). A failure stays until a later save starts. */
export const trackSave = <A>(botId: string, save: Promise<A>): Promise<A> => {
  const s = states.get(botId) ?? { going: 0, failed: false, shown: "idle" }
  states.set(botId, s)
  const show = (shown: SaveState) => {
    s.shown = shown
    listeners.forEach((l) => l())
  }
  if (s.going === 0) s.failed = false
  s.going++
  show("saving")
  const end = (failed: boolean) => {
    s.going--
    s.failed ||= failed
    if (s.going === 0) show(s.failed ? "failed" : "saved")
  }
  save.then(
    () => end(false),
    () => end(true),
  )
  return save
}

/** The state to show while Bot settings are open; opening them starts from nothing said. */
export const useSaveState = (botId: string): SaveState => {
  useEffect(() => {
    if (states.get(botId)?.going === 0) {
      states.delete(botId)
      listeners.forEach((l) => l())
    }
  }, [botId])
  return useSyncExternalStore(subscribe, () => states.get(botId)?.shown ?? "idle")
}

// ---- The Bot itself ---------------------------------------------------------------------------------------------

const AGENT_KEYS = ["initiative", "role", "askAccess", "gates", "gatesFollowMode", "teamLimits"] as const

const send = (session: Session, base: Bot, patch: Partial<Bot>): Promise<Bot> =>
  AGENT_KEYS.some((k) => k in patch)
    ? session.call("agents.updateBot", { botId: base.id, ...patch } as never)
    : session.run((call) => saveBotEdit(call, base, patch))

const savers = new WeakMap<Session, Map<string, SaveBot>>()

const saverOf = (session: Session, bot: Bot): SaveBot => {
  const mine = savers.get(session) ?? new Map<string, SaveBot>()
  savers.set(session, mine)
  const saver =
    mine.get(bot.id) ??
    makeSaver({
      read: () => session.getState().store.bots.find((b) => b.bot.id === bot.id)?.bot ?? bot,
      show: (next) => session.update((s) => withBot(s, next)),
      send: (base, patch) => send(session, base, patch),
    })
  mine.set(bot.id, saver)
  return saver
}

/** Saves a change to the Bot, shown at once; answers whether it was saved. A failure is said in a toast too, for one
 *  that comes after the pop-up closed. */
export const useSaveBot = (bot: Bot) => {
  const session = useSession()
  const toast = useToast()
  return (patch: BotPatch, call?: () => Promise<Bot>): Promise<boolean> =>
    trackSave(bot.id, saverOf(session, bot)(patch, call)).then(
      () => true,
      (e: Error) => {
        toast(e.message)
        return false
      },
    )
}

const placeSavers = new WeakMap<Session, Map<string, Save<BotGroupPlace>>>()

const placeSaverOf = (session: Session, place: BotGroupPlace): Save<BotGroupPlace> => {
  const mine = placeSavers.get(session) ?? new Map<string, Save<BotGroupPlace>>()
  placeSavers.set(session, mine)
  const { botId, groupId } = place
  const key = `${botId} ${groupId}`
  const saver =
    mine.get(key) ??
    makeSaver<BotGroupPlace>({
      read: () => placesOf(session.getState().store, botId)?.find((p) => p.groupId === groupId) ?? place,
      show: (next) => session.update((s) => withPlace(s, next)),
      send: (_, patch) => session.run((call) => savePlaceEdit(call, botId, groupId, patch)),
    })
  mine.set(key, saver)
  return saver
}

/** `useSaveBot` for the Bot's settings in one Group, in a line of its own. */
export const useSavePlace = (place: BotGroupPlace) => {
  const session = useSession()
  const toast = useToast()
  return (patch: PlacePatch): Promise<boolean> =>
    trackSave(place.botId, placeSaverOf(session, place)(patch)).then(
      () => true,
      (e: Error) => {
        toast(e.message)
        return false
      },
    )
}

// ---- Text ---------------------------------------------------------------------------------------------------------

/** What is typed and not saved yet, by field. It outlives the screen, so a failed save never loses it. */
const drafts = new Map<string, { text: string; sending: Promise<boolean> | null }>()
onForgetAccount(() => drafts.clear())

export const draftText = (key: string) => drafts.get(key)?.text
export const setDraftText = (key: string, text: string) => void drafts.set(key, { text, sending: null })
export const dropDraft = (key: string) => void drafts.delete(key)

/**
 * A text field that saves when it is left, and when its screen or the pop-up closes. `clean` makes the value to save
 * from what was typed; null means it can't be saved (an empty name), and the saved one comes back. One field a mount:
 * give its component a `key` when the field changes.
 *
 * Text kept from an earlier visit (its save failed) shows, but isn't sent by leaving the field: the saved text may be
 * newer by now, from another device. `kept` says so, for `KeptNote`; typing on, or `resend`, makes it a normal change.
 */
export const useSavedText = (o: {
  key: string
  saved: string
  save: (text: string) => Promise<boolean>
  clean?: (text: string) => string | null
  /** Its save can't overwrite something newer, so text kept from before is sent like any other. */
  resend?: boolean
}) => {
  const [typed, setTyped] = useState(() => draftText(o.key))
  const [kept, setKept] = useState(() => !o.resend && drafts.has(o.key) && !drafts.get(o.key)?.sending)
  const held = useRef(kept)
  const release = () => {
    held.current = false
    setKept(false)
  }
  const latest = useRef(o)
  latest.current = o
  const drop = () => {
    dropDraft(latest.current.key)
    setTyped(undefined)
    release()
  }
  /** Saves what is typed, if anything is; answers whether nothing is left unsaved. */
  const commit = async (): Promise<boolean> => {
    const { key, saved, save, clean } = latest.current
    const d = drafts.get(key)
    if (!d || held.current) return true
    if (d.sending) return d.sending
    const text = clean ? clean(d.text) : d.text
    if (text !== null && text !== saved) {
      d.sending = save(text)
      const ok = await d.sending
      d.sending = null
      if (!ok) return false
    }
    // Typed on since: that is the next save's.
    if (drafts.get(key) === d) drop()
    return true
  }
  useEffect(() => () => void commit(), [])
  return {
    value: typed ?? o.saved,
    kept,
    /** Sends text kept from before. */
    sendKept: () => {
      release()
      return commit()
    },
    set: (text: string) => {
      release()
      setDraftText(o.key, text)
      setTyped(text)
    },
    /** Forgets what is typed: the saved text comes back. */
    drop,
    commit,
  }
}

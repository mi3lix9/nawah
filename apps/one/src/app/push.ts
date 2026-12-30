// Notifications on a phone (specs/bot-summaries/PUSH.md, Phones and Relay; the web has push.web.ts). The build decides
// whether there are any: Android's needs the publisher's Firebase file, an iPhone's NAWAH_IOS_PUSH (one.config.ts).
import { type NewPushDevice, PushNotice, type PushPhone, RELAY_PATH, RelayPhone } from "@nawah/contracts"
import { locale } from "@nawah/ui/i18n"
import { Option, Schema } from "effect"
import { One } from "one"
import { t } from "../i18n.ts"
import type { Session } from "../session/session.ts"
import { readPref, writePref } from "../session/storage.ts"
import { unregister } from "./unregister" // no extension: the platform file wins

/** `none`: this device or server can't. `ask`: nobody was asked yet. `blocked`: only the device's settings change it. */
export type PushState = "none" | "ask" | "on" | "blocked"
export type PushAnswer = "on" | "blocked" | "later" | "failed"
/** Where a press goes: an address (the web), or what the notification says it is about. */
export type PushTo = { readonly path: string } | { readonly notice: PushNotice }
/** Has it been read? `null`: it came through a relay and says nothing. */
export type PushRead = (notice: PushNotice | null) => boolean

const PHONE: PushPhone = process.env.ONE_PLATFORM === "ios" ? "ios" : "android"
const RELAY = process.env.ONE_PUBLIC_NAWAH_RELAY?.replace(/\/+$/, "") || null
const CHANNEL = "messages"
const PATIENCE_MS = 20_000

/** This build can. A build from before the setting has no such question. */
const able = (() => {
  try {
    return One.Notifications.isPushAvailable()
  } catch {
    return false
  }
})()

/** Notifications work in this app. False hides their page and rows in Settings. */
export const pushWorks = able

// The phone answers later, and the app asks in the middle of drawing: this is what it said last.
let now: PushState = able ? "ask" : "none"
const heard = (p: { readonly granted: boolean; readonly canAskAgain: boolean }) => {
  now = p.granted ? "on" : p.canAskAgain ? "ask" : "blocked"
}
export const lookAtPush = async (): Promise<void> => {
  if (able) await One.Notifications.getPermissions().then(heard, () => {})
}
void lookAtPush()

export const pushState = (): PushState => now

/** An address from this app's own relay when the server names it: any keys the server has are then for another app. Else
 *  the phone's token, when the server has keys. */
const wayTo = (server: { readonly android: boolean; readonly ios: boolean; readonly relay: string | null }) =>
  RELAY !== null && server.relay === RELAY ? "relay" : server[PHONE] ? "token" : null

/** Whether this server can send to this device. */
export const canPush = (session: Session): Promise<boolean> =>
  able
    ? session.call("push.server", {}).then(
        (server) => wayTo(server) !== null,
        () => false,
      )
    : Promise.resolve(false)

const askRelay = (path: string, body: object) =>
  fetch(`${RELAY}${RELAY_PATH}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

// The relay's address for this phone, and those it was not yet told to forget: the phone was offline. The app gives a
// server only the address, never the token.
const relayAddress = async (token: string, language: "en" | "ar") => {
  const old = readPref("pushRelay")
  const answer = await askRelay("register", { kind: PHONE, token, language, ...(old ? { address: old } : {}) })
  if (!answer.ok) throw new Error("the relay didn't answer")
  const { address } = Schema.decodeUnknownSync(RelayPhone)(await answer.json())
  writePref("pushRelay", address)
  return address
}
const left = () => (readPref("pushRelayLeft") ?? "").split(" ").filter(Boolean)
const forgetLeft = () => {
  for (const address of left())
    void askRelay("forget", { address }).then(
      (answer) =>
        answer.ok &&
        writePref(
          "pushRelayLeft",
          left()
            .filter((a) => a !== address)
            .join(" ") || null,
        ),
      () => {},
    )
}
const leaveRelay = () => {
  const address = readPref("pushRelay")
  if (address === null) return
  writePref("pushRelay", null)
  writePref("pushRelayLeft", [...left(), address].join(" "))
  forgetLeft()
}
if (able) forgetLeft()

/** Counts the sign-outs, and sign-ups given up: one that was still under way must not outlive it. */
let drops = 0
/** Whose session this phone is signed up for, for when its token changes. */
let kept: Session | null = null

/** Nobody is signed in here any more: this device stops showing their messages, also when the server can't be told. */
export const dropPush = (): void => {
  if (!able) return
  drops++
  kept = null
  // Android's NawahPushService reads this one: without it, it shows nothing.
  writePref("pushTo", null)
  unregister()
  leaveRelay()
  void One.Notifications.dismissAll().catch(() => {})
}

/** This phone's address, told to the server. */
const signUpNow = async (session: Session) => {
  const before = drops
  const me = session.getState().store.me?.person.id
  const way = wayTo(await session.call("push.server", {}))
  if (me === undefined || way === null) throw new Error("this server can't send here")
  const language = locale() === "ar" ? "ar" : "en"
  // Android asks for a channel; the person can change how it sounds, and its name follows the app's language.
  await One.Notifications.setChannel(CHANNEL, { name: t("push.channel"), importance: "high" })
  const { data: token } = await One.Notifications.getDevicePushToken()
  if (drops !== before) throw new Error("signed out meanwhile")
  const device: NewPushDevice =
    way === "token"
      ? { _tag: PHONE, token }
      : { _tag: "relay", address: await relayAddress(token, language), phone: PHONE }
  if (drops !== before) {
    leaveRelay()
    throw new Error("signed out meanwhile")
  }
  if (way === "token") leaveRelay()
  // Before the server knows: what it then sends is for this person.
  writePref("pushTo", me)
  kept = session
  const mine = await session.call("push.register", { device, language })
  if (drops !== before) await session.call("push.remove", { id: mine.id })
}

/** One at a time: two at once would each get an address, and the later one ends the other's. */
let turn: Promise<unknown> = Promise.resolve()
const signUp = (session: Session): Promise<void> => {
  const mine = turn.then(() => {
    // Google's service can stay silent for good (a phone without it): the person gets an answer, and what still comes
    // after it counts for nothing.
    let timer: ReturnType<typeof setTimeout> | undefined
    const patience = new Promise<never>((_, no) => {
      timer = setTimeout(() => {
        drops++
        no(new Error("no answer"))
      }, PATIENCE_MS)
    })
    return Promise.race([signUpNow(session), patience]).finally(() => clearTimeout(timer))
  })
  turn = mine.catch(() => {})
  return mine
}

/** Asks the person, and signs this device up. */
export const turnOnPush = async (session: Session): Promise<PushAnswer> => {
  if (!able) return "failed"
  const said = await One.Notifications.requestPermissions().catch(() => null)
  if (said === null) return "failed"
  heard(said)
  if (!said.granted) return said.canAskAgain ? "later" : "blocked"
  return signUp(session).then(
    () => "on" as const,
    () => "failed" as const,
  )
}

/** At every start of someone who turned them on here: the server learns this device's address again (it can change, and
 *  belongs to the session). */
export const keepPush = (session: Session): void => {
  if (!able) return
  void lookAtPush().then(() => (now === "on" ? signUp(session).catch(() => {}) : undefined))
}
if (able) One.Notifications.addPushTokenListener(() => void (kept && signUp(kept).catch(() => {})))

const Data = Schema.Struct({ notice: Schema.fromJsonString(PushNotice) })
type Shown = { readonly request: { readonly identifier: string; readonly content: { readonly data: unknown } } }
/** What it is about; null when it came through a relay. */
const noticeOf = (n: Shown): PushNotice | null =>
  Option.getOrNull(Option.map(Schema.decodeUnknownOption(Data)(n.request.content.data), (d) => d.notice))

/** A notification was pressed: `open` gets what it is about. Also the press that started the app. Returns how to stop. */
export const onPushOpened = (open: (to: PushTo) => void): (() => void) => {
  if (!able) return () => {}
  const pressed = (r: { readonly notification: Shown }) => {
    One.Notifications.clearLastResponse()
    One.Notifications.acknowledgeResponse(r.notification.request.identifier)
    const notice = noticeOf(r.notification)
    if (notice) open({ notice })
  }
  const first = One.Notifications.getLastResponse()
  if (first) pressed(first)
  const heard = One.Notifications.addResponseReceivedListener(pressed)
  return () => heard.remove()
}

const showing = (show: boolean) => ({
  shouldShowBanner: show,
  shouldShowList: show,
  shouldPlaySound: show,
  shouldSetBadge: false,
})

/** With the app open: what was read already isn't shown, nor a relay's, for the app shows the message itself. */
export const onPushArrived = (read: PushRead): (() => void) => {
  if (!able) return () => {}
  One.Notifications.setHandler({
    handleNotification: (n) => showing(!read(noticeOf(n))),
  })
  // Not `null`: that hides them all.
  return () => One.Notifications.setHandler({ handleNotification: () => showing(true) })
}

/** Takes what was read off the screen. */
export const clearPush = async (read: PushRead): Promise<void> => {
  if (!able) return
  const shown = await One.Notifications.getPresented()
  await Promise.all(shown.filter((n) => read(noticeOf(n))).map((n) => One.Notifications.dismiss(n.request.identifier)))
}

// Notifications on a phone (specs/bot-summaries/PUSH.md, Phones and Relay; the web has push.web.ts). The build decides
// whether there are any: Android's needs the publisher's Firebase file, an iPhone's NAWAH_IOS_PUSH (one.config.ts).
import { type NewPushDevice, PushNotice, type PushPhone, RELAY_PATH, RelayPhone } from "@nawah/contracts"
import { locale } from "@nawah/ui/i18n"
import { Option, Schema } from "effect"
import { One } from "one"
import { t } from "../i18n.ts"
import type { Session } from "../session/session.ts"
import { readPref, writePref } from "../session/storage.ts"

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

/** This phone's own token when the server can send to it, else a relay's address, when that is the relay of this app. */
const wayTo = (server: { readonly android: boolean; readonly ios: boolean; readonly relay: string | null }) =>
  server[PHONE] ? "token" : RELAY !== null && server.relay === RELAY ? "relay" : null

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

/** What the relay calls this phone, for this token and language. The app gives a server that, never the token. */
const Relayed = Schema.fromJsonString(
  Schema.Struct({
    address: RelayPhone.fields.address,
    token: Schema.String,
    language: Schema.String,
    at: Schema.Number,
  }),
)
const relayed = () => Option.getOrNull(Schema.decodeUnknownOption(Relayed)(readPref("pushRelay")))
/** The relay forgets a phone that says nothing for months. */
const RENEW_MS = 7 * 86_400_000

const relayAddress = async (token: string, language: "en" | "ar") => {
  const old = relayed()
  if (old && old.token === token && old.language === language && Date.now() - old.at < RENEW_MS) return old.address
  const answer = await askRelay("register", { kind: PHONE, token, language, ...(old ? { address: old.address } : {}) })
  if (!answer.ok) throw new Error("the relay didn't answer")
  const { address } = Schema.decodeUnknownSync(RelayPhone)(await answer.json())
  writePref("pushRelay", JSON.stringify({ address, token, language, at: Date.now() }))
  return address
}
const leaveRelay = () => {
  const old = relayed()
  writePref("pushRelay", null)
  if (old && RELAY !== null) void askRelay("forget", { address: old.address }).catch(() => {})
}

/** Counts the sign-outs: a sign-up that was still under way must not outlive one. */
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
  leaveRelay()
  void One.Notifications.dismissAll().catch(() => {})
}

/** This phone's address, told to the server. */
const signUp = async (session: Session) => {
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
  await session.call("push.register", { device, language })
}

/** Asks the person, and signs this device up. */
export const turnOnPush = async (session: Session): Promise<PushAnswer> => {
  if (!able) return "failed"
  const said = await One.Notifications.requestPermissions().catch(() => null)
  if (said === null) return "failed"
  heard(said)
  if (!said.granted) return said.canAskAgain ? "later" : "blocked"
  // Google's service can stay silent for good (a phone without it): the person gets an answer.
  const patience = new Promise<never>((_, no) => setTimeout(() => no(new Error("no answer")), PATIENCE_MS))
  return Promise.race([signUp(session), patience]).then(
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

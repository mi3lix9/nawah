// The fake server's push notifications (specs/bot-summaries/PUSH.md): settings and devices. Nothing is ever sent.
import {
  DEFAULT_PUSH_SETTINGS,
  type NewPushDevice,
  type PushDevice,
  type PushDeviceId,
  type PushServer,
  type PushSettings,
} from "@nawah/contracts"
import { type FakeDb, FakeError } from "./db.ts"

const DAY = 86_400_000
/** A made-up VAPID key of the right length: the browser is never really subscribed with it. */
const WEB_KEY = "BAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0-P0A"

export class FakePush {
  settings: PushSettings = DEFAULT_PUSH_SETTINGS
  devices: Array<PushDevice> = []

  constructor(private readonly db: FakeDb) {}

  /** My other devices already get them; this one doesn't yet. */
  seed() {
    const device = (n: number, name: string, days: number): PushDevice => ({
      id: `pd_${n}` as PushDeviceId,
      kind: "web",
      name,
      current: false,
      createdAt: (this.db.now() - days * DAY) as PushDevice["createdAt"],
    })
    this.devices = [device(1, "Chrome on Windows", 24), device(2, "Firefox on Linux", 70)]
  }

  list(ios: boolean) {
    return this.devices.filter((d) => ios || d.kind !== "ios")
  }

  get server(): PushServer {
    return this.db.options.push === false
      ? { webKey: null, android: false, ios: false, relay: null }
      : { webKey: WEB_KEY, android: true, ios: true, relay: null }
  }

  /** One device a session: a new address replaces the old one. */
  register(device: NewPushDevice): PushDevice {
    const mine = this.devices.find((d) => d.current)
    const next: PushDevice = {
      id: mine?.id ?? ("pd_this" as PushDeviceId),
      kind: device._tag === "relay" ? device.phone : device._tag,
      name: device._tag === "web" ? "This browser" : "This phone",
      current: true,
      createdAt: mine?.createdAt ?? (this.db.now() as PushDevice["createdAt"]),
    }
    this.devices = [next, ...this.devices.filter((d) => !d.current)]
    return next
  }

  remove(id: string) {
    if (!this.devices.some((d) => d.id === id)) throw new FakeError("NotFound", `push device ${id}`)
    this.devices = this.devices.filter((d) => d.id !== id)
  }

  setSettings(patch: { readonly [K in keyof PushSettings]?: PushSettings[K] | undefined }) {
    this.settings = {
      enabled: patch.enabled ?? this.settings.enabled,
      hideText: patch.hideText ?? this.settings.hideText,
    }
    return this.settings
  }
}

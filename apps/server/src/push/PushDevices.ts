import {
  Conflict,
  DEFAULT_PUSH_SETTINGS,
  Forbidden,
  Invalid,
  type NewPushDevice,
  NotFound,
  type PersonId,
  type PushDevice,
  type PushDeviceId,
  type PushLanguage,
  type PushServer,
  type PushSettings,
  type SessionId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { now, sha256 } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { validKeys } from "./crypto.ts"
import { parseEndpoint } from "./endpoint.ts"
import { PushKeysRef } from "./settings.ts"

export const MAX_DEVICES = 20

interface DeviceRow {
  readonly id: string
  readonly kind: PushDevice["kind"]
  readonly sessionId: string
  readonly name: string | null
  readonly createdAt: number
}

/** The apps and browsers that get a person's notifications, and that person's settings for all of them. */
export class PushDevices extends Context.Service<
  PushDevices,
  {
    readonly server: PushServer
    /** This session's app gets my notifications. The same address again is the same device; a new one replaces it. */
    register(
      me: PersonId,
      sessionId: SessionId,
      device: NewPushDevice,
      language?: PushLanguage,
    ): Effect.Effect<PushDevice, Invalid | Forbidden | Conflict>
    remove(me: PersonId, id: PushDeviceId): Effect.Effect<void, NotFound>
    /** `ios`: iPhones too, for an app that can read them. */
    list(me: PersonId, sessionId: SessionId, ios?: boolean): Effect.Effect<Array<PushDevice>>
    settings(me: PersonId): Effect.Effect<PushSettings>
    setSettings(me: PersonId, patch: Partial<PushSettings>): Effect.Effect<PushSettings>
  }
>()("@nawah/server/push/PushDevices") {
  static readonly layer = Layer.effect(
    PushDevices,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const keys = yield* PushKeysRef
      const workspace = yield* Workspace
      const server: PushServer = {
        webKey: keys.web?.publicKey ?? null,
        android: keys.fcm !== null,
        ios: keys.apns !== null,
        relay: keys.relay,
      }
      const takes = (device: NewPushDevice): boolean => {
        switch (device._tag) {
          case "web":
            return keys.web !== null
          case "android":
            return keys.fcm !== null
          case "ios":
            return keys.apns !== null
          case "relay":
            return keys.relay !== null
        }
      }
      const addressOf = (device: NewPushDevice): string => {
        switch (device._tag) {
          case "web":
            return device.endpoint
          case "relay":
            return device.address
          case "android":
          case "ios":
            return device.token
        }
      }

      const toDevice = (r: DeviceRow, sessionId: SessionId): PushDevice => ({
        id: r.id as PushDeviceId,
        kind: r.kind,
        name: r.name,
        current: r.sessionId === sessionId,
        createdAt: r.createdAt,
      })

      const list = Effect.fn("PushDevices.list")(function* (me: PersonId, sessionId: SessionId, ios = false) {
        const rows = yield* sql<DeviceRow>`
          SELECT d.id, COALESCE(d.phone, d.kind) AS kind, d.session_id, s.device AS name, d.created_at
          FROM push_devices d JOIN sessions s ON s.id = d.session_id
          WHERE d.person_id = ${me} AND s.expires_at > ${yield* now} AND (${ios} OR COALESCE(d.phone, d.kind) <> 'ios')
          ORDER BY d.created_at DESC, d.id DESC`
        return rows.map((r) => toDevice(r, sessionId))
      }, Effect.orDie)

      const register = Effect.fn("PushDevices.register")(function* (
        me: PersonId,
        sessionId: SessionId,
        device: NewPushDevice,
        language: PushLanguage = "en",
      ) {
        if (!takes(device)) return yield* new Invalid({ message: "Notifications are off on this server" })
        if (device._tag === "web") {
          if (parseEndpoint(device.endpoint) === null)
            return yield* new Invalid({ message: "That isn't a push service's address" })
          if (!(yield* Effect.promise(() => validKeys(device.keys))))
            return yield* new Invalid({ message: "The subscription's keys are wrong" })
        }
        if (!(yield* workspace.allowed(me)))
          return yield* new Forbidden({ message: "You're not in this workspace. Ask an admin for an invite link." })
        const address = addressOf(device)
        const phone = device._tag === "relay" ? device.phone : null
        const web = device._tag === "web" ? device.keys : null
        const hash = sha256(address)
        const t = yield* now
        const id = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // The same browser with another person signed in: theirs goes, with what still waits for it. And an app
              // has one address: this session's older one is stale.
              yield* sql`
                DELETE FROM push_devices WHERE (address_hash = ${hash} AND person_id <> ${me})
                  OR (session_id = ${sessionId} AND address_hash <> ${hash})`
              const [row] = yield* sql<{ id: string }>`
                INSERT INTO push_devices 
                  (id, person_id, session_id, kind, phone, address, address_hash, p256dh, auth, language, created_at)
                SELECT ${`pd_${Bun.randomUUIDv7()}`}::text, ${me}::text, s.id, ${device._tag}::text, ${phone}::text, ${address}::text,
                  ${hash}::text, ${web?.p256dh ?? null}::text, ${web?.auth ?? null}::text, ${language}::text, ${t}::float8
                FROM sessions s WHERE s.id = ${sessionId} AND s.person_id = ${me} AND s.expires_at > ${t}
                ON CONFLICT (address_hash) DO UPDATE SET session_id = EXCLUDED.session_id, p256dh = EXCLUDED.p256dh,
                  auth = EXCLUDED.auth, language = EXCLUDED.language WHERE push_devices.person_id = EXCLUDED.person_id
                RETURNING id`
              yield* sql`
                DELETE FROM push_devices WHERE person_id = ${me} AND id NOT IN (
                  SELECT id FROM push_devices WHERE person_id = ${me} ORDER BY created_at DESC, id DESC LIMIT ${MAX_DEVICES})`
              return row?.id ?? null
            }),
          )
          .pipe(Effect.orDie)
        const mine = (yield* list(me, sessionId, true)).find((d) => d.id === id)
        // The session ended meanwhile, or two people registered one address at the same moment.
        if (!mine) return yield* new Conflict({ message: "Couldn't turn on notifications here. Try again." })
        return mine
      })

      const remove = Effect.fn("PushDevices.remove")(function* (me: PersonId, id: PushDeviceId) {
        const gone = yield* sql`DELETE FROM push_devices WHERE id = ${id} AND person_id = ${me} RETURNING id`.pipe(
          Effect.orDie,
        )
        if (gone.length === 0) return yield* new NotFound({ what: "device", id })
      })

      const settings = Effect.fn("PushDevices.settings")(function* (me: PersonId) {
        const [row] = yield* sql<PushSettings>`SELECT enabled, hide_text FROM push_settings WHERE person_id = ${me}`
        return row ?? DEFAULT_PUSH_SETTINGS
      }, Effect.orDie)

      const setSettings = Effect.fn("PushDevices.setSettings")(function* (me: PersonId, patch: Partial<PushSettings>) {
        const [enabled, hideText] = [patch.enabled ?? null, patch.hideText ?? null]
        // One statement, so two devices changing one setting each both win.
        const [row] = yield* sql<PushSettings>`
          INSERT INTO push_settings (person_id, enabled, hide_text)
          VALUES (${me}, ${enabled ?? DEFAULT_PUSH_SETTINGS.enabled}, ${hideText ?? DEFAULT_PUSH_SETTINGS.hideText})
          ON CONFLICT (person_id) DO UPDATE SET enabled = COALESCE(${enabled}::boolean, push_settings.enabled),
            hide_text = COALESCE(${hideText}::boolean, push_settings.hide_text)
          RETURNING enabled, hide_text`
        return row!
      }, Effect.orDie)

      return PushDevices.of({ server, register, remove, list, settings, setSettings })
    }),
  )
}

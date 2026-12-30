import { PushRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { PushDevices } from "./PushDevices.ts"

/** The PushRpcs handlers of one socket. */
export const pushHandlers = Effect.gen(function* () {
  const { personId: me, sessionId } = yield* CurrentPerson
  const devices = yield* PushDevices
  return PushRpcs.of({
    "push.server": () => Effect.succeed(devices.server),
    "push.register": ({ device, language }) => devices.register(me, sessionId, device, language),
    "push.remove": ({ id }) => devices.remove(me, id),
    "push.devices": ({ ios }) => devices.list(me, sessionId, ios),
    "push.settings": () => devices.settings(me),
    "push.setSettings": ({ patch }) => devices.setSettings(me, patch),
  })
})

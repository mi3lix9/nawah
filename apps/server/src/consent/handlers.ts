import { ConsentRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { BotConsent } from "./BotConsent.ts"

/** The ConsentRpcs handlers of one socket. */
export const consentHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const consent = yield* BotConsent
  return ConsentRpcs.of({
    "consents.list": () => consent.list(me),
    "consents.set": ({ target, companies, allow }) => consent.set(me, target, companies, allow),
  })
})

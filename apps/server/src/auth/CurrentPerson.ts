import { Context } from "effect"
import type { PersonId, SessionId } from "@nawah/contracts"

/** The person behind this socket. Provided once per WebSocket, from its ticket, with the session that ticket belongs to. */
export class CurrentPerson extends Context.Service<
  CurrentPerson,
  { readonly personId: PersonId; readonly sessionId: SessionId }
>()("@nawah/server/auth/CurrentPerson") {}

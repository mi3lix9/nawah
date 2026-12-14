import { Context } from "effect"
import type { PersonId } from "@nawah/contracts"

/** The person behind this socket. Provided once per WebSocket, from its ticket. */
export class CurrentPerson extends Context.Service<CurrentPerson, { readonly personId: PersonId }>()(
  "@nawah/server/auth/CurrentPerson",
) {}

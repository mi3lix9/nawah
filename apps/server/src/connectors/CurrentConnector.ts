import type { ConnectorId, PersonId } from "@nawah/contracts"
import { Context } from "effect"

/** The connector behind this socket, from its token. A revoked one may connect, but `hello` answers `ConnectorRevoked`. */
export class CurrentConnector extends Context.Service<
  CurrentConnector,
  { readonly connectorId: ConnectorId; readonly ownerId: PersonId; readonly revoked: boolean }
>()("@nawah/server/connectors/CurrentConnector") {}

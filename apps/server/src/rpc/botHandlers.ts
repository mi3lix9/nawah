import { Invalid } from "@nawah/contracts"
import { Effect } from "effect"

const notYet = Effect.fail(new Invalid({ message: "Bots arrive in round 2" }))

/** Bot, connector and approval RPCs. Round 2 (S3) replaces these with the real thing. */
export const botHandlers = {
  "connectors.list": () => Effect.succeed([]),
  "connectors.createLink": () => notYet,
  "connectors.revoke": () => notYet,
  "connectors.projects": () => notYet,
  "bots.list": () => Effect.succeed([]),
  "bots.create": () => notYet,
  "bots.update": () => notYet,
  "bots.delete": () => notYet,
  "bots.openChat": () => notYet,
  "bots.stop": () => notYet,
  "approvals.get": () => notYet,
  "approvals.pending": () => Effect.succeed([]),
  "approvals.decide": () => notYet,
  "approvals.rules": () => notYet,
  "approvals.removeRule": () => notYet,
}

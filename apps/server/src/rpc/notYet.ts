import { Invalid } from "@nawah/contracts"
import { Effect } from "effect"

/** A bot-platform handler whose slice hasn't landed yet. */
export const notYet = () => Effect.fail(new Invalid({ message: "Not available on this server yet" }))

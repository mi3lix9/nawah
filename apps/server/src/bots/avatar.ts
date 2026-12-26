import { type BotAvatar, Invalid } from "@nawah/contracts"
import { Effect } from "effect"
import { validateAvatar } from "open-bot-avatar"

/**
 * Checked by the library that draws it: it measures the path, and that the eyes sit on it. The avatar is kept as it was
 * given, not in the library's own spelling, so a ready-made one is still known by its path.
 */
export const drawable = (avatar: BotAvatar): Effect.Effect<BotAvatar, Invalid> => {
  const checked = validateAvatar(avatar.definition)
  return checked.ok
    ? Effect.succeed(avatar)
    : Effect.fail(new Invalid({ message: `That avatar can't be drawn: ${checked.errors.join("; ")}` }))
}

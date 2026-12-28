import { word } from "./words.ts"

/** After a Bot's name, wherever it is shown. */
export const BotTag = () => (
  <span className="inline-flex shrink-0 items-center rounded-pill bg-bot-soft px-2 py-px text-label font-semibold text-bot">
    {word("bot")}
  </span>
)

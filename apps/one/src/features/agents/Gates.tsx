// Bot settings → Access → "Ask before…" (specs/bot-platform §5): five kinds of action, each Never / If unsure /
// Always. Applies to every run of the Bot, whoever or whatever started it.
import type { Bot, GateLevel, Gates as GatesT } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { cn, useToast } from "../../ui/index.ts"
import { patchAgent } from "./data.ts"
import { SectionTitle } from "./parts.tsx"

const KEYS: ReadonlyArray<keyof GatesT> = ["sendOutside", "outsideCode", "promise", "spend", "proactivePost"]
const LEVELS: ReadonlyArray<GateLevel> = ["never", "unsure", "always"]

export const GatesSection = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const toast = useToast()
  return (
    <section aria-label={t("ag.gates")} className="flex flex-col gap-3">
      <SectionTitle title={t("ag.gates")} hint={t("ag.gatesHint")} />
      <ul className="flex flex-col divide-y divide-[var(--rule)] rounded-xl border border-[var(--rule)]">
        {KEYS.map((key) => (
          <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
            <span className="flex min-w-[10rem] flex-1 flex-col">
              <span className="text-sm font-medium">{t(`ag.gate.${key}`)}</span>
              <span className="text-xs text-[var(--muted)]">{t(`ag.gate.${key}Hint`)}</span>
            </span>
            <div
              role="radiogroup"
              aria-label={t(`ag.gate.${key}`)}
              className="flex shrink-0 gap-0.5 rounded-lg bg-[var(--surface-2)] p-0.5"
            >
              {LEVELS.map((level) => {
                const on = bot.gates[key] === level
                return (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={cn(
                      "rounded-md px-2 py-1 text-xs transition-colors",
                      on
                        ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-sm"
                        : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
                    )}
                    onClick={() =>
                      patchAgent(session, bot, { gates: { ...bot.gates, [key]: level } }).catch((e: Error) =>
                        toast(e.message),
                      )
                    }
                  >
                    {t(`ag.level.${level}`)}
                  </button>
                )
              })}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

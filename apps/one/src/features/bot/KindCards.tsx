// "Who is this Bot for?": the three kinds, each with a drawing of where the Bot is. New Bot and Bot settings › General.
import { BOT_KINDS } from "@nawah/client"
import type { BotKind } from "@nawah/contracts"
import type { ReactNode } from "react"
import { t } from "../../i18n.ts"
import { cn, useRadios } from "../../ui/index.ts"

const dot = "shrink-0 rounded-full"
const frame = "flex w-[74px] flex-col justify-center gap-2.5 rounded-md border-[1.5px] px-2.5"
const here = "border-[var(--accent)] bg-[var(--bg)]"

/** Its own chat with me. */
const chat = (
  <span className={cn(frame, here)}>
    <span className="flex items-center gap-1.5">
      <span className={cn(dot, "h-3 w-3 bg-[var(--accent)]")} />
      <span className="h-1.5 flex-1 rounded-full bg-[var(--rule-strong)]" />
    </span>
    <span className="h-2 w-[80%] rounded-full bg-[var(--accent)]" />
  </span>
)
/** A Group with it in the middle. */
const group = (
  <span className={cn(frame, here, "items-center gap-1.5")}>
    <span className={cn(dot, "h-4 w-4 bg-[var(--accent)]")} />
    <span className="flex gap-1.5">
      {[0, 1, 2].map((i) => (
        <span key={i} className={cn(dot, "h-3 w-3 bg-[var(--rule-strong)]")} />
      ))}
    </span>
  </span>
)
const nowhere = <span className={cn(frame, "border-dashed border-[var(--rule-strong)]")} />

const ART: Record<BotKind, ReactNode> = {
  me: chat,
  group: (
    <>
      {group}
      {nowhere}
    </>
  ),
  everywhere: (
    <>
      {group}
      {chat}
    </>
  ),
}

export const KindCards = ({
  value,
  change,
  disabled = false,
}: {
  value: BotKind
  change: (kind: BotKind) => void
  disabled?: boolean
}) => {
  const radio = useRadios(BOT_KINDS, value, change)
  return (
    <div role="radiogroup" aria-label={t("botKind.title")} className="grid gap-2.5 md:grid-cols-3">
      {BOT_KINDS.map((kind, i) => (
        <button
          key={kind}
          {...radio(i)}
          disabled={disabled}
          data-choice={kind}
          className={cn(
            "flex flex-col gap-2 rounded-xl border p-2.5 text-start transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_40%,transparent)] disabled:opacity-50",
            kind === value
              ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
              : "border-[var(--rule)] hover:bg-[var(--hover)]",
          )}
        >
          <span
            aria-hidden="true"
            className="flex h-[76px] w-full justify-center gap-2.5 rounded-lg bg-[var(--surface-2)] p-2"
          >
            {ART[kind]}
          </span>
          <span className="flex items-center gap-2 text-sm font-semibold">
            <span
              aria-hidden="true"
              className={cn(
                "h-4 w-4 shrink-0 rounded-full",
                kind === value ? "border-[5px] border-[var(--accent)]" : "border-[1.5px] border-[var(--muted)]",
              )}
            />
            {t(`botKind.${kind}`)}
          </span>
          <span className="text-[12.5px] leading-normal text-[var(--muted)]">{t(`botKind.${kind}Hint`)}</span>
        </button>
      ))}
    </div>
  )
}

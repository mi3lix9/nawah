// "Who is this Bot for?": the three kinds of Bot (specs/bot-model/SPEC.md §2) as picture cards, in New Bot and in Bot
// settings › General.
import { BOT_KINDS } from "@nawah/client"
import type { BotKind } from "@nawah/contracts"
import type { ReactNode } from "react"
import { t } from "../../i18n.ts"
import { cn } from "../../ui/index.ts"
import { PictureCards } from "./settings/parts.tsx"

const Frame = ({ on, children }: { on: boolean; children?: ReactNode }) => (
  <span
    className={cn(
      "flex min-w-0 flex-1 flex-col justify-center gap-2 rounded-md border-[1.5px] px-2",
      on ? "border-[var(--accent)] bg-[var(--bg)]" : "border-dashed border-[var(--rule-strong)]",
    )}
  >
    {children}
  </span>
)

/** A chat of two: the Bot answers me. */
const Chat = (
  <Frame on>
    <span className="flex items-center gap-1.5">
      <span className="h-3 w-3 shrink-0 rounded-full bg-[var(--accent)]" />
      <span className="h-1.5 w-[55%] rounded-full bg-[var(--rule-strong)]" />
    </span>
    <span className="ms-auto h-2.5 w-[60%] rounded-full bg-[var(--accent)]" />
  </Frame>
)

/** A Group: the Bot over its members. */
const Group = (
  <Frame on>
    <span className="mx-auto h-4 w-4 rounded-full bg-[var(--accent)]" />
    <span className="flex justify-center gap-1.5">
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-3 w-3 rounded-full bg-[var(--rule-strong)]" />
      ))}
    </span>
  </Frame>
)

const ART: Record<BotKind, ReactNode> = {
  me: <span className="mx-auto flex w-1/2 min-w-20">{Chat}</span>,
  group: (
    <span className="flex flex-1 gap-2">
      {Group}
      <Frame on={false} />
    </span>
  ),
  everywhere: (
    <span className="flex flex-1 gap-2">
      {Group}
      {Chat}
    </span>
  ),
}

/** `value` null: nothing picked yet. */
export const KindCards = ({
  value,
  change,
  disabled = false,
}: {
  value: BotKind | null
  change: (kind: BotKind) => void
  disabled?: boolean
}) => (
  <PictureCards
    label={t("bot.kind")}
    value={value}
    options={BOT_KINDS.map((kind) => ({
      value: kind,
      title: t(`bot.kind.${kind}`),
      sub: t(`bot.kind.${kind}Hint`),
      art: ART[kind],
    }))}
    pick={change}
    disabled={disabled}
  />
)

// The small line on a message that says why it's there: "⏰ Scheduled" / "◎ Check-in" / "🔁 Follow-up" on a reply an
// automation started, "asked by Coder" on a team handoff, a "✉️ Email" badge on what came in or went out through a
// Connection, and "Internal" on a note that never leaves the room.
import { askedByWords, automationChip, directory, isInternal, type Store, whoOf } from "@nawah/client"
import type { Message } from "@nawah/contracts"

import type { CSSProperties } from "one/jsx"
import { t } from "../../i18n.ts"
import { connectionEmoji } from "./ConnectionsTab.tsx"

const chip = "inline-flex items-center gap-1 rounded-full px-1.5 text-[11px] leading-[18px] font-medium"

const automationIcon = (kind: string) =>
  kind === "check-in" ? "◎" : kind === "once" || kind === "follow-up" ? "🔁" : "⏰"

/** Yellow, whatever side the bubble is on. */
export const internalStyle: CSSProperties = {
  background: "color-mix(in srgb, #facc15 26%, var(--bg))",
  color: "var(--ink)",
  boxShadow: "inset 0 0 0 1px color-mix(in srgb, #ca8a04 35%, transparent)",
}

export const hasTags = (m: Message) => m.automation !== null || m.askedBy !== null || m.via !== null || isInternal(m)

export const MessageTags = ({ m, store }: { m: Message; store: Store }) => {
  if (!hasTags(m)) return null
  return (
    <div data-tags="" className="-mb-0.5 flex flex-wrap items-center gap-1.5">
      {isInternal(m) ? (
        <span
          className={`${chip} bg-[color-mix(in_srgb,#ca8a04_22%,transparent)] tracking-wide text-[#854d0e] uppercase dark:text-[#fde68a]`}
        >
          {t("ag.internal")}
        </span>
      ) : null}
      {m.automation ? (
        <span className={`${chip} bg-[var(--accent-soft)] text-[var(--accent)]`}>
          <span aria-hidden="true">{automationIcon(m.automation.kind)}</span>
          {automationChip(m.automation)}
        </span>
      ) : null}
      {m.askedBy ? (
        <span className={`${chip} bg-[color-mix(in_srgb,var(--bot)_14%,transparent)] text-[var(--bot)]`}>
          {askedByWords(whoOf(directory(store), m.askedBy).name)}
        </span>
      ) : null}
      {m.via ? (
        <span className={`${chip} bg-[color-mix(in_srgb,var(--ink)_8%,transparent)] text-[var(--ink-2)]`}>
          <span aria-hidden="true">{connectionEmoji(m.via)}</span>
          {t(`ag.conn.${m.via}`)}
        </span>
      ) : null}
    </div>
  )
}

// The small line on a message that says why it's there: "Scheduled" on a reply an automation started, "asked by Coder"
// when one Bot asked another, "Email" on what came in or went out through a Connection, and "Internal note" on what never
// leaves the Room.
import { askedByWords, automationChip, directory, isInternal, type Store, whoOf } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import type { CSSProperties } from "one/jsx"
import { t } from "../../i18n.ts"
import { Icon, type IconName } from "../../ui/index.ts"
import { connectionIcon } from "./parts.tsx"

/** Its own color, whatever side the bubble is on. */
export const internalStyle: CSSProperties = {
  background: "var(--warn-soft)",
  color: "var(--ink)",
  ["--said" as string]: "var(--ink)",
  boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--warn) 35%, transparent)",
}

export const hasTags = (m: Message) => m.automation !== null || m.askedBy !== null || m.via !== null || isInternal(m)

const Tag = ({ icon, words, warn = false }: { icon: IconName; words: string; warn?: boolean }) => (
  <span className={`inline-flex items-center gap-1 text-meta ${warn ? "font-semibold text-warn" : "opacity-80"}`}>
    <Icon name={icon} size={14} />
    {words}
  </span>
)

export const MessageTags = ({ m, store }: { m: Message; store: Store }) =>
  hasTags(m) ? (
    <div data-tags="" className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {isInternal(m) ? <Tag icon="lock" words={t("chat.internal")} warn /> : null}
      {m.automation ? <Tag icon="clock" words={automationChip(m.automation)} /> : null}
      {m.askedBy ? <Tag icon="bot" words={askedByWords(whoOf(directory(store), m.askedBy).name)} /> : null}
      {m.via ? <Tag icon={connectionIcon(m.via)} words={t(`ag.conn.${m.via}`)} /> : null}
    </div>
  ) : null

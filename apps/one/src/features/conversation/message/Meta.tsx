// The small print in a bubble's corner: pinned, edited, the time, and on mine whether it arrived and was read.
import type { ReceiptState } from "@nawah/client"
import { t } from "../../../i18n.ts"
import { cn, Icon } from "../../../ui/index.ts"

export type Receipt = ReceiptState | "pending"

/** One check (sent), two (arrived; in color once read), a clock (on its way). */
const GLYPHS = {
  sent: ["M5 12.5l4 4L19 6.5"],
  delivered: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  read: ["M1 12.5l4.5 4.5L14 7.5", "M11.5 16l1 1L22 7.5"],
  pending: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
} as const
const WORDS = {
  sent: "receipt.sent",
  delivered: "receipt.delivered",
  read: "receipt.read",
  pending: "receipt.sending",
} as const

const Glyph = ({ state }: { state: Receipt }) => (
  <svg
    viewBox="0 0 24 24"
    width={15}
    height={15}
    fill="none"
    stroke="currentColor"
    strokeWidth={2.4}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {GLYPHS[state].map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
)

export const Meta = ({
  time,
  state = null,
  edited = false,
  pinned = false,
  className,
}: {
  time: string | null
  state?: Receipt | null
  edited?: boolean
  pinned?: boolean
  className?: string
}) => (
  <span
    data-meta=""
    className={cn("inline-flex h-4.5 shrink-0 items-center gap-0.75 text-tiny whitespace-nowrap", className)}
  >
    {pinned ? (
      <span role="img" aria-label={t("pins.pinned")} className="inline-flex opacity-75">
        <Icon name="pin" size={12} />
      </span>
    ) : null}
    {edited ? <span className="opacity-75">{t("message.edited")}</span> : null}
    {time ? <time className="opacity-75">{time}</time> : null}
    {state ? (
      <span
        role="img"
        data-receipt={state}
        aria-label={t(WORDS[state])}
        className={cn("inline-flex", state === "read" ? "text-bubble-me-read" : "opacity-75")}
      >
        <Glyph state={state} />
      </span>
    ) : null}
  </span>
)

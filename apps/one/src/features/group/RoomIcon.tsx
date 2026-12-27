// A Room's icon, and picking one.
import type { RoomKind } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { cn, Field, Icon, press, Sheet } from "../../ui/index.ts"

export const KIND_ICON = { chat: "hash", announcements: "megaphone", forum: "forum" } as const

/** Its emoji, or its kind's drawing (# for a chat) without one. */
export const RoomGlyph = ({
  icon,
  kind = "chat",
  size = 18,
}: {
  icon: string | null
  kind?: RoomKind | undefined
  size?: number
}) =>
  icon ? (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center leading-none"
      style={{ width: size + 2, height: size + 2, fontSize: size }}
    >
      {icon}
    </span>
  ) : (
    <Icon name={KIND_ICON[kind] ?? "hash"} size={size} />
  )

/** The same on a small tile, so emoji and drawings line up in a list of settings. */
export const RoomTile = ({ icon, kind }: { icon: string | null; kind?: RoomKind | undefined }) => (
  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-accent-soft text-ink">
    <RoomGlyph icon={icon} kind={kind} />
  </span>
)

const ICONS = [
  "💬",
  "📢",
  "🎨",
  "🚀",
  "🐛",
  "📦",
  "📅",
  "💡",
  "📚",
  "🎮",
  "🏠",
  "⚙️",
  "❤️",
  "🎉",
  "✈️",
  "🍽️",
  "⚽",
  "🎵",
]

/** `value` "" is no emoji: the kind's own drawing. */
export const RoomIconSheet = ({
  open,
  value,
  kind,
  onPick,
  onClose,
}: {
  open: boolean
  value: string
  kind: RoomKind
  onPick: (value: string) => void
  onClose: () => void
}) => (
  <Sheet open={open} onCancel={onClose} label={t("gs.icon")} title={t("gs.icon")} className="md:max-w-90">
    <div className="flex flex-col gap-4 px-3 pb-4">
      <div role="group" aria-label={t("gs.icon")} className="flex flex-wrap gap-1">
        {["", ...ICONS].map((e) => (
          <button
            key={e || "none"}
            type="button"
            aria-label={e === "" ? t("gs.noIcon") : e}
            aria-pressed={value === e}
            className={cn(
              "flex h-12 w-12 items-center justify-center rounded-control",
              press,
              value === e ? "bg-accent-soft ring-2 ring-accent ring-inset" : "bg-field",
            )}
            onClick={() => {
              onPick(e)
              onClose()
            }}
          >
            <RoomGlyph icon={e || null} kind={kind} size={22} />
          </button>
        ))}
      </div>
      <Field
        label={t("gs.iconOther")}
        placeholder="🙂"
        maxLength={16}
        value={ICONS.includes(value) ? "" : value}
        onChange={(v) => onPick(v.trim())}
      />
    </div>
  </Sheet>
)

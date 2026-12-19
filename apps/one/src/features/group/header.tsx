// Port of apps/web/src/features/group/header.ts: a room's icon and the room icon picker.
import { t } from "../../i18n.ts"
import { cn, Icon } from "../../ui/index.ts"

/** A room's icon: its emoji, or # without one. */
export const RoomGlyph = ({ icon, size = 17 }: { icon: string | null; size?: number }) =>
  icon ? (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center leading-none"
      style={{ width: size + 2, height: size + 2, fontSize: size }}
    >
      {icon}
    </span>
  ) : (
    <Icon name="hash" size={size} />
  )

const ICONS = ["💬", "📢", "🎨", "🚀", "🐛", "📦", "📅", "💡", "📚", "🎮", "🏠", "⚙️", "❤️", "🎉"]

/** # (none), a row of common emoji, and a box for any other. `value` "" is none. */
export const RoomIconPicker = ({ value, pick }: { value: string; pick: (value: string) => void }) => (
  <div role="group" aria-label={t("roomIcon")} className="flex flex-col gap-2">
    <span className="text-sm font-medium">{t("roomIcon")}</span>
    <div className="flex flex-wrap gap-1">
      {["", ...ICONS].map((e) => (
        <button
          key={e || "none"}
          type="button"
          aria-label={e === "" ? t("roomIconNone") : e}
          aria-pressed={value === e}
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-xl text-lg hover:bg-[var(--hover)]",
            value === e && "bg-[var(--selected)] ring-1 ring-[var(--accent)]",
          )}
          onClick={() => pick(e)}
        >
          {e === "" ? <Icon name="hash" size={17} /> : e}
        </button>
      ))}
      <input
        aria-label={t("roomIconOther")}
        placeholder="🙂"
        maxLength={16}
        className="h-9 w-14 rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] text-center text-lg outline-none focus:border-[var(--accent)]"
        value={ICONS.includes(value) ? "" : value}
        onChange={(e) => pick(e.currentTarget.value.trim())}
      />
    </div>
  </div>
)

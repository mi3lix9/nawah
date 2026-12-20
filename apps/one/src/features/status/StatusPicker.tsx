// Port of apps/web/src/features/status/view.ts: Set a status. One field (emoji + text), suggestions while it's empty,
// then how long it lasts; Do not disturb beside it. The body of the `Status` sheet (SheetHost puts it in the Sheet).
import { activeRule, type ClearAfter, clearAfterWords, rulesPaused } from "@nawah/client"
import { useState } from "react"
import { myStatus } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { type AllKey, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon } from "../../ui/index.ts"
import { type StatusDraft, useStatusActions } from "./actions.ts"

/** Suggestions, each with the duration it usually lasts; Focusing also turns on Do not disturb. */
export const PRESETS: ReadonlyArray<{ emoji: string; text: AllKey; clearAfter: ClearAfter; dnd: boolean }> = [
  { emoji: "🗓️", text: "statusMeeting", clearAfter: "1h", dnd: false },
  { emoji: "🚌", text: "statusCommuting", clearAfter: "30m", dnd: false },
  { emoji: "🎧", text: "statusFocusing", clearAfter: "1h", dnd: true },
  { emoji: "🤒", text: "statusSick", clearAfter: "today", dnd: false },
  { emoji: "🏡", text: "statusRemote", clearAfter: "today", dnd: false },
  { emoji: "🌴", text: "statusVacation", clearAfter: "never", dnd: false },
]

const EMOJI = ["🗓️", "🚌", "🎧", "🤒", "🏡", "🌴", "🍽️", "☕", "📞", "💬", "✈️", "🚀", "💻", "🧠", "🎉", "🙂"]

const words = (k: ClearAfter) => clearAfterWords().find(([c]) => c === k)?.[1] ?? ""

export const EmojiPicker = ({
  emoji,
  pick,
  options = EMOJI,
}: {
  emoji: string
  pick: (e: string) => void
  options?: ReadonlyArray<string>
}) => {
  const [open, setOpen] = useState(false)
  // A dropdown under the button, as the web's <details>; picking one closes it.
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label={t("chooseEmoji")}
        aria-expanded={open}
        className="flex h-8 w-8 items-center justify-center rounded-md text-lg text-[var(--muted)] hover:bg-[var(--hover)]"
        onClick={() => setOpen(!open)}
      >
        {emoji || <Icon name="smile" size={18} />}
      </button>
      {open ? (
        <div
          role="group"
          aria-label={t("me.emoji")}
          className="absolute start-0 top-full z-10 mt-1 grid w-max grid-cols-8 gap-0.5 rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-1 shadow-[var(--shadow)]"
        >
          {options.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={t("me.emojiNamed", { emoji: e })}
              className={cn(
                "h-8 w-8 rounded-md text-lg hover:bg-[var(--hover)]",
                emoji === e && "bg-[var(--selected)]",
              )}
              onClick={() => {
                pick(e)
                setOpen(false)
              }}
            >
              {e}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export const StatusPicker = () => {
  const { store } = useSessionState()
  const actions = useStatusActions()
  const now = store.me ? myStatus(store, store.me) : null
  // Filled with my current status when it opens.
  const [s, setS] = useState<StatusDraft>(() => ({
    emoji: now?.custom?.emoji ?? "",
    text: now?.custom?.text ?? "",
    clearAfter: "never",
    dnd: now?.dnd ?? false,
  }))
  const set = (patch: Partial<StatusDraft>) => setS((d) => ({ ...d, ...patch }))
  const empty = s.emoji === "" && s.text === ""
  const unchanged =
    s.emoji === (now?.custom?.emoji ?? "") &&
    s.text === (now?.custom?.text ?? "") &&
    s.dnd === (now?.dnd ?? false) &&
    s.clearAfter === "never"
  const rule = rulesPaused(store.statusRules, Date.now()) ? null : activeRule(store.statusRules)
  return (
    <form
      aria-label={t("setStatus")}
      className="flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!unchanged) void actions.save(s)
      }}
    >
      {rule ? (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--ink-2)]"
        >
          <Icon name="clock" size={14} className="mt-0.5" />
          <span>{t("rules.heldNote", { name: `${rule.group.emoji} ${rule.group.name}` })}</span>
        </p>
      ) : null}
      <div className="flex h-11 items-center gap-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--bg)] ps-1.5 pe-1 shadow-xs focus-within:border-[var(--accent)] focus-within:ring-3 focus-within:ring-[var(--accent-soft)]">
        <EmojiPicker emoji={s.emoji} pick={(emoji) => set({ emoji })} />
        <input
          aria-label={t("me.statusText")}
          placeholder={t("me.statusPlaceholder")}
          maxLength={100}
          dir="auto"
          autoFocus
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--muted)]"
          value={s.text}
          onChange={(e) => set({ text: e.currentTarget.value })}
        />
        {empty ? null : (
          <button
            type="button"
            aria-label={t("clearStatusText")}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            onClick={() => setS({ emoji: "", text: "", clearAfter: "never", dnd: s.dnd })}
          >
            <Icon name="close" size={15} />
          </button>
        )}
      </div>
      {empty ? (
        <section aria-label={t("statusSuggestions")}>
          <h3 className="mb-1 px-1 text-xs font-medium text-[var(--muted)]">{t("statusSuggestions")}</h3>
          <ul className="flex flex-col">
            {PRESETS.map((p) => (
              <li key={p.text}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-start text-sm hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none"
                  onClick={() =>
                    setS((d) => ({ emoji: p.emoji, text: t(p.text), clearAfter: p.clearAfter, dnd: p.dnd || d.dnd }))
                  }
                >
                  <span className="w-6 text-center text-lg">{p.emoji}</span>
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{t(p.text)}</span>
                    <span className="ms-1.5 text-[var(--muted)]">
                      {`— ${[words(p.clearAfter), p.dnd ? t("presence.dnd") : null].filter(Boolean).join(" · ")}`}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 px-1 text-xs font-medium text-[var(--muted)]">{t("me.clearAfter")}</legend>
          <div role="radiogroup" aria-label={t("me.clearAfter")} className="flex flex-wrap gap-1.5">
            {clearAfterWords().map(([k, w]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={s.clearAfter === k}
                className={cn(
                  "h-8 rounded-md border px-3 text-sm transition-colors",
                  s.clearAfter === k
                    ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]"
                    : "border-[var(--rule)] hover:bg-[var(--hover)]",
                )}
                onClick={() => set({ clearAfter: k })}
              >
                {w}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={s.dnd}
        className="flex items-center gap-3 rounded-lg border border-[var(--rule)] px-3 py-2.5 text-start hover:bg-[var(--hover)]"
        onClick={() => set({ dnd: !s.dnd })}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{t("presence.dnd")}</span>
          <span className="block text-xs text-[var(--muted)]">{t("dndAbout")}</span>
        </span>
        {/* The switch's track and thumb (shadcn Switch). */}
        <span
          aria-hidden="true"
          className={cn(
            "relative h-5 w-9 shrink-0 rounded-full transition-colors",
            s.dnd ? "bg-[var(--danger)]" : "bg-[var(--rule-strong)]",
          )}
        >
          <span
            className={cn(
              "absolute start-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
              s.dnd && "translate-x-4 rtl:-translate-x-4",
            )}
          />
        </span>
      </button>
      <div className="flex items-center gap-2 pt-1">
        {now?.custom ? (
          <Button variant="ghost" className="-ms-2 text-[var(--danger)]" onClick={() => void actions.clear()}>
            {t("clearStatus")}
          </Button>
        ) : null}
        <Button variant="ghost" className="ms-auto" onClick={() => openSheet(null)}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={unchanged}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  )
}

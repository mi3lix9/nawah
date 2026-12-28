// My status: an emoji and a few words, suggestions that fill them, and when it goes by itself.
import { activeRule, type ClearAfter, clearAfterWords, rulesPaused } from "@nawah/client"
import { useState } from "react"
import { iso, type AllKey, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Sheet } from "../../ui/index.ts"
import { ChipButton, ChipChoice, EmojiField, useOffline } from "../settings/pieces.tsx"
import { type StatusDraft, useStatusActions } from "./actions.ts"
import { endWords, useMyStatus } from "./rows.tsx"

export interface Suggestion {
  readonly emoji: string
  readonly text: AllKey
  readonly clearAfter: ClearAfter
  readonly dnd: boolean
}

/** Each with how long it usually lasts; Focusing also turns on Do not disturb. */
const SUGGESTIONS: ReadonlyArray<Suggestion> = [
  { emoji: "🗓️", text: "statusMeeting", clearAfter: "1h", dnd: false },
  { emoji: "🚌", text: "statusCommuting", clearAfter: "30m", dnd: false },
  { emoji: "🎧", text: "statusFocusing", clearAfter: "1h", dnd: true },
  { emoji: "🤒", text: "statusSick", clearAfter: "today", dnd: false },
  { emoji: "🏡", text: "statusRemote", clearAfter: "today", dnd: false },
  { emoji: "🌴", text: "statusVacation", clearAfter: "never", dnd: false },
]

export const StatusSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { store } = useSessionState()
  const actions = useStatusActions()
  const offline = useOffline()
  const now = useMyStatus()
  // Filled with my status as it is when the sheet opens.
  const [s, setS] = useState<StatusDraft>(() => ({
    emoji: now?.custom?.emoji ?? "",
    text: now?.custom?.text ?? "",
    // Set again, it keeps the end it has.
    clearAfter: now?.custom ? (now.custom.until === undefined ? "never" : "same") : "1h",
    dnd: false,
  }))
  const set = (patch: Partial<StatusDraft>) => setS((d) => ({ ...d, ...patch }))
  const empty = s.emoji === "" && s.text.trim() === ""
  const rules = store.statusRules
  const rule = rulesPaused(rules, Date.now()) ? null : activeRule(rules)
  const save = () => {
    if (!empty && !offline) void actions.save({ ...s, text: s.text.trim() })
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("status.mine")}
      title={t("status.mine")}
      className="md:max-w-110"
      foot={
        <>
          <Button variant="main" wide disabled={empty || offline} onClick={save}>
            {t("status.set")}
          </Button>
          {now?.custom ? (
            <Button wide disabled={offline} onClick={() => void actions.clear()}>
              {t("clearStatus")}
            </Button>
          ) : null}
        </>
      }
    >
      <form
        aria-label={t("status.mine")}
        className="flex flex-col gap-1 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <EmojiField
          emoji={s.emoji || null}
          onEmoji={(emoji) => set({ emoji })}
          onNone={() => set({ emoji: "" })}
          label={t("me.statusText")}
          placeholder={t("me.statusPlaceholder")}
          max={100}
          autoFocus
          value={s.text}
          onChange={(text) => set({ text })}
        />
        <Heading>{t("statusSuggestions")}</Heading>
        <div className="flex flex-wrap gap-2 px-3 py-1">
          {SUGGESTIONS.map((x) => (
            <ChipButton
              key={x.text}
              on={s.emoji === x.emoji && s.text === t(x.text)}
              onClick={() => set({ emoji: x.emoji, text: t(x.text), clearAfter: x.clearAfter, dnd: x.dnd })}
            >
              {`${x.emoji} ${t(x.text)}`}
            </ChipButton>
          ))}
        </div>
        {s.dnd && !now?.dnd ? (
          <p role="status" className="m-0 px-4 text-meta wrap-anywhere text-muted">
            {t("status.withDnd")}
          </p>
        ) : null}
        <Heading>{t("me.clearAfter")}</Heading>
        <ChipChoice
          label={t("me.clearAfter")}
          value={s.clearAfter}
          options={[
            ...(now?.custom?.until === undefined ? [] : [["same", endWords(now.custom)] as const]),
            ...CLEAR_ORDER.map((k) => [k, clearWord(k)] as const),
          ]}
          onPick={(clearAfter) => set({ clearAfter })}
        />
        {rules.groups.some((g) => g.enabled) ? (
          <p className="m-0 px-4 pt-2 text-meta wrap-anywhere text-muted">
            {rule
              ? t("rules.heldNote", { name: iso(`${rule.group.emoji} ${rule.group.name}`) })
              : t("status.untilRule")}
          </p>
        ) : null}
      </form>
    </Sheet>
  )
}

const CLEAR_ORDER: ReadonlyArray<ClearAfter> = ["30m", "1h", "4h", "today", "never"]
const clearWord = (k: ClearAfter) => clearAfterWords().find(([c]) => c === k)?.[1] ?? ""

const Heading = ({ children }: { children: string }) => (
  <h3 className="m-0 px-4 pt-3 text-meta font-semibold text-muted">{children}</h3>
)

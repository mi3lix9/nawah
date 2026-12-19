// Settings › Feed: show the Feed tab (auto, shown, hidden), where new channels go and whether to ask on join, the
// Feed's view, and mark read as I scroll. Kept per account on the server (feed.setPrefs).
import type { FeedPrefs } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Switch } from "../../ui/index.ts"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { useChannelActions } from "./data.ts"
import { ShowInPicker } from "./sheets.tsx"

/** A small segmented choice in a settings row. */
const Choice = <V extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: V
  options: ReadonlyArray<readonly [V, string]>
  onChange: (v: V) => void
}) => (
  <div role="radiogroup" aria-label={label} className="flex shrink-0 gap-0.5 rounded-lg bg-[var(--surface-2)] p-0.5">
    {options.map(([v, text]) => (
      <button
        key={v}
        type="button"
        role="radio"
        aria-checked={value === v}
        className={cn(
          "h-7 rounded-md px-2.5 text-xs font-medium",
          value === v ? "bg-[var(--bg)] text-[var(--ink)] shadow-xs" : "text-[var(--muted)] hover:text-[var(--ink)]",
        )}
        onClick={() => onChange(v)}
      >
        {text}
      </button>
    ))}
  </div>
)

export const FeedSettingsPage = () => {
  const { store } = useSessionState()
  const act = useChannelActions()
  const prefs = store.feedPrefs
  const set = (patch: Partial<FeedPrefs>) => void act.setPrefs({ ...prefs, ...patch }).catch(() => {})
  return (
    <div data-feed-settings="" className="flex flex-col gap-6">
      <SettingsGroup title={t("feed.title")} hint={prefs.tab === "hidden" ? t("feed.hiddenHint") : t("feed.tabHint")}>
        <SettingsRow
          label={t("feed.showTab")}
          trailing={
            <Choice
              label={t("feed.showTab")}
              value={prefs.tab}
              options={[
                ["auto", t("feed.tab.auto")],
                ["shown", t("feed.tab.shown")],
                ["hidden", t("feed.tab.hidden")],
              ]}
              onChange={(tab) => set({ tab })}
            />
          }
        />
      </SettingsGroup>
      <SettingsGroup title={t("feed.newChannels")} hint={t("feed.newChannelsHint")}>
        <li className="px-3.5 py-2.5">
          <ShowInPicker value={prefs.defaultShowIn} onChange={(defaultShowIn) => set({ defaultShowIn })} />
        </li>
        <SettingsRow
          label={t("feed.askOnJoin")}
          trailing={
            <Switch
              label={t("feed.askOnJoin")}
              checked={prefs.askOnJoin}
              onCheckedChange={(askOnJoin) => set({ askOnJoin })}
            />
          }
        />
      </SettingsGroup>
      <SettingsGroup title={t("feed.reading")}>
        <SettingsRow
          label={t("feed.view")}
          trailing={
            <Choice
              label={t("feed.view")}
              value={prefs.view}
              options={[
                ["posts", t("feed.view.posts")],
                ["channels", t("feed.view.channels")],
              ]}
              onChange={(view) => set({ view })}
            />
          }
        />
        <SettingsRow
          label={t("feed.markRead")}
          sub={t("feed.markReadSub")}
          trailing={
            <Switch
              label={t("feed.markRead")}
              checked={prefs.markReadOnScroll}
              onCheckedChange={(markReadOnScroll) => set({ markReadOnScroll })}
            />
          }
        />
      </SettingsGroup>
    </div>
  )
}

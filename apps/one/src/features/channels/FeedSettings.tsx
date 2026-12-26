// Settings › Feed: whether the Feed has a tab, where a new Channel shows, and marking posts read. Kept with my account.
import type { FeedPrefs } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Choice, Row, RowGroup, Section, Segmented } from "../../ui/index.ts"
import { useChannelActions } from "./data.ts"

export const FeedSettingsPage = () => {
  const { feedPrefs: prefs } = useSessionState().store
  const act = useChannelActions()
  const set = (patch: Partial<FeedPrefs>) => void act.setPrefs({ ...prefs, ...patch }).catch(() => {})
  return (
    <div data-feed-settings="" className="flex flex-col">
      <Section title={t("feed.showTab")} hint={t(prefs.tab === "hidden" ? "feed.hiddenHint" : "feed.tabHint")}>
        <Segmented
          label={t("feed.showTab")}
          value={prefs.tab}
          options={(["auto", "shown", "hidden"] as const).map((v) => ({ value: v, label: t(`feed.tab.${v}`) }))}
          onPick={(tab) => set({ tab })}
        />
      </Section>
      <Section title={t("feed.newChannels")}>
        <Choice
          label={t("feed.newChannels")}
          value={prefs.defaultShowIn}
          options={(["feed", "chats", "both"] as const).map((v) => ({ value: v, label: t(`channel.in.${v}`) }))}
          onPick={(defaultShowIn) => set({ defaultShowIn })}
        />
      </Section>
      <Section title={t("feed.reading")}>
        <RowGroup>
          <Row
            icon="info"
            label={t("feed.askOnJoin")}
            on={prefs.askOnJoin}
            onToggle={(askOnJoin) => set({ askOnJoin })}
          />
          <Row
            icon="eye"
            label={t("feed.markRead")}
            sub={t("feed.markReadSub")}
            on={prefs.markReadOnScroll}
            onToggle={(markReadOnScroll) => set({ markReadOnScroll })}
          />
        </RowGroup>
      </Section>
    </div>
  )
}

// Settings › Feed: whether the Feed has a tab, where a new channel's posts go, and marking them read. Kept with my account.
import type { FeedPrefs } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Choice, Row, RowGroup, Section } from "../../ui/index.ts"
import { NotSaved, Page, useOffline } from "../settings/pieces.tsx"
import { useSaves } from "../settings/save.ts"
import { useChannelActions } from "./data.ts"

export const FeedSettingsPage = () => {
  const { feedPrefs: prefs } = useSessionState().store
  const act = useChannelActions()
  const offline = useOffline()
  const { save, row } = useSaves()
  const set = (key: string, patch: Partial<FeedPrefs>) => void save(key, () => act.setPrefs({ ...prefs, ...patch }))
  return (
    <Page title={t("feed.title")} root>
      <Section title={t("feed.showTab")} hint={t(prefs.tab === "hidden" ? "feed.hiddenHint" : "feed.tabHint")}>
        <Choice
          label={t("feed.showTab")}
          value={prefs.tab}
          options={(["auto", "shown", "hidden"] as const).map((v) => ({ value: v, label: t(`feed.tab.${v}`) }))}
          disabled={offline}
          onPick={(tab) => set("tab", { tab })}
        />
        <NotSaved {...row("tab")} />
      </Section>
      <Section title={t("feed.newChannels")} hint={t("feed.newChannelsHint")}>
        <Choice
          label={t("feed.newChannels")}
          value={prefs.defaultShowIn}
          options={(["chats", "feed", "both"] as const).map((v) => ({ value: v, label: t(`channel.in.${v}`) }))}
          disabled={offline}
          onPick={(defaultShowIn) => set("where", { defaultShowIn })}
        />
        <NotSaved {...row("where")} />
        <RowGroup>
          <Row
            icon="info"
            label={t("feed.askOnJoin")}
            on={prefs.askOnJoin}
            disabled={offline}
            onToggle={(askOnJoin) => set("ask", { askOnJoin })}
            {...row("ask")}
          />
        </RowGroup>
      </Section>
      <Section title={t("feed.reading")}>
        <RowGroup>
          <Row
            icon="checkCheck"
            label={t("feed.markRead")}
            sub={t("feed.markReadSub")}
            on={prefs.markReadOnScroll}
            disabled={offline}
            onToggle={(markReadOnScroll) => set("read", { markReadOnScroll })}
            {...row("read")}
          />
        </RowGroup>
      </Section>
    </Page>
  )
}

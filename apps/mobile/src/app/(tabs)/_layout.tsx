import { unreadConversations, unreadInbox } from "@nawah/client"
import { NativeTabs } from "expo-router/native-tabs"
import { useSessionState } from "../../bridge/provider.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

/** The web's phone BottomBar: Chats, Inbox, Me (SPEC §10.3), with its unread badges. */
export default function TabsLayout() {
  const c = useColors()
  const { store } = useSessionState()
  const chats = unreadConversations(store)
  const inbox = unreadInbox(store)
  return (
    <NativeTabs
      backgroundColor={c.bg}
      indicatorColor={c.accentSoft}
      tintColor={c.accent}
      iconColor={{ default: c.muted, selected: c.accent }}
      labelStyle={{ default: { color: c.muted }, selected: { color: c.accent } }}
      badgeBackgroundColor={c.accent}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>{t("tabs.chats")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="bubble.left.and.bubble.right" md="chat" />
        {chats > 0 ? <NativeTabs.Trigger.Badge>{String(chats)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="inbox">
        <NativeTabs.Trigger.Label>{t("tabs.inbox")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="bell" md="notifications" />
        {inbox > 0 ? <NativeTabs.Trigger.Badge>{String(inbox)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="me">
        <NativeTabs.Trigger.Label>{t("tabs.me")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.crop.circle" md="account_circle" />
      </NativeTabs.Trigger>
    </NativeTabs>
  )
}

import { unreadConversations } from "@nawah/client"
import * as Haptics from "expo-haptics"
import { NativeTabs } from "expo-router/native-tabs"
import { useSessionState } from "../../bridge/provider.tsx"
import { t } from "../../i18n/index.ts"
import { barColor } from "../../layout/tint.ts"
import { useLook } from "../../theme.ts"

/** The web's phone BottomBar: Chats, Settings (SPEC §10.3), with its unread badges, in the theme's colors. */
export default function TabsLayout() {
  const { colors: c, wallpaper } = useLook()
  const { store } = useSessionState()
  const chats = unreadConversations(store)
  return (
    <NativeTabs
      backgroundColor={barColor(c, wallpaper)}
      indicatorColor={c.accentSoft}
      rippleColor={c.accentSoft}
      tintColor={c.accent}
      iconColor={{ default: c.muted, selected: c.accent }}
      // Material 3's selected label is the ink: the accent is only held to 3:1 (Aurora's teal on dark reads dim).
      labelStyle={{ default: { color: c.muted }, selected: { color: c.ink } }}
      badgeBackgroundColor={c.accent}
      badgeTextColor={c.accentInk}
      screenListeners={{ tabPress: () => void Haptics.selectionAsync() }}
    >
      <NativeTabs.Trigger name="(chats)">
        <NativeTabs.Trigger.Label>{t("tabs.chats")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="bubble.left.and.bubble.right" md="chat" />
        {chats > 0 ? <NativeTabs.Trigger.Badge>{String(chats)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="me">
        <NativeTabs.Trigger.Label>{t("tabs.settings")}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="gearshape" md="settings" />
      </NativeTabs.Trigger>
    </NativeTabs>
  )
}

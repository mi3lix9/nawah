// Native tabs: Chats (the home list) and Settings, as the web phone's bottom bar.
import { Tabs } from "one"
import { t } from "../../src/i18n.ts"

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="index" options={{ title: t("tabs.chats"), tabBarIcon: { type: "sfSymbol", name: "bubble.left.and.bubble.right" } }} />
      <Tabs.Screen name="settings" options={{ title: t("tabs.settings"), tabBarIcon: { type: "sfSymbol", name: "gearshape" } }} />
    </Tabs>
  )
}

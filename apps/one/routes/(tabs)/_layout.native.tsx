// Native tabs: Chats (the home list) and Settings, as the web phone's bottom bar. Icons are the kit's paths, drawn
// as SVG (the tab bar tints their shape). The Chats header has New (Chat, Group or Bot).
import { paths, type IconName } from "@nawah/ui/iconPaths"
import { Stack, Tabs } from "one"
import { setUi } from "../../src/app/ui.ts"
import { t } from "../../src/i18n.ts"

const tabIcon =
  (name: IconName) =>
  ({ color, size }: { color: unknown; size: number }) => (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke={color as string}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="index" options={{ title: t("tabs.chats"), tabBarIcon: tabIcon("chat") }}>
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="square.and.pencil" onClick={() => setUi({ newOpen: true })}>
            {t("newWhat")}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      </Tabs.Screen>
      <Tabs.Screen name="settings" options={{ title: t("tabs.settings"), tabBarIcon: tabIcon("gear") }} />
    </Tabs>
  )
}

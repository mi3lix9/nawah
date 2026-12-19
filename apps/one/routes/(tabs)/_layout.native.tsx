// Native tabs: Chats (the home list), Contacts and Settings, as the web phone's bottom bar. Icons are the kit's paths, drawn
// as SVG (the tab bar tints their shape). The Chats header has New (Chat, Group or Bot); Android's is the page's own.
import { unreadConversations } from "@nawah/client"
import { paths, type IconName } from "@nawah/ui/iconPaths"
import { Stack, Tabs, usePathname } from "one"
import { setUi } from "../../src/app/ui.ts"
import { t } from "../../src/i18n.ts"
import { useSessionState } from "../../src/session/provider.tsx"

const android = process.env.ONE_PLATFORM === "android"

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
  // Android tabs have no header of their own: the root stack's header over the tabs names the focused tab.
  const path = usePathname()
  const settings = path.startsWith("/settings")
  const contacts = path.startsWith("/contacts")
  const unread = unreadConversations(useSessionState().store)
  return (
    <>
      {/* Android: Chats draws its own top bar (title, New as an icon); a native toolbar action there is ALL-CAPS text. */}
      <Stack.Screen
        options={{
          title: settings ? t("tabs.settings") : contacts ? t("contacts.title") : t("tabs.chats"),
          headerShown: settings || !android,
        }}
      >
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="square.and.pencil"
            hidden={settings || contacts || android}
            onClick={() => setUi({ newOpen: true })}
          >
            {t("newChat")}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      </Stack.Screen>
      <Tabs>
        <Tabs.Screen
          name="index"
          options={{
            title: t("tabs.chats"),
            tabBarIcon: tabIcon("chat"),
            ...(unread > 0 ? { tabBarBadge: unread } : {}),
          }}
        />
        <Tabs.Screen name="contacts" options={{ title: t("contacts.title"), tabBarIcon: tabIcon("contacts") }} />
        <Tabs.Screen name="settings" options={{ title: t("tabs.settings"), tabBarIcon: tabIcon("gear") }} />
      </Tabs>
    </>
  )
}

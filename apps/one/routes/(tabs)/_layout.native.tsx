// Native tabs: Chats (the home list; Home and People in a workspace), Feed (once I subscribe to a channel, per Settings › Feed), Contacts and Settings, as the web phone's bottom bar. Icons are the kit's paths, drawn
// as SVG (the tab bar tints their shape). The Chats header has New (Chat, Group or Bot); Android's is the page's own.
import { feedTabShown, homeUnread } from "@nawah/client"
import { paths, type IconName } from "@nawah/ui/iconPaths"
import { Stack, Tabs, usePathname } from "one"
import { setUi } from "../../src/app/ui.ts"
import { t } from "../../src/i18n.ts"
import { useSessionState } from "../../src/session/provider.tsx"
import { useThemeScope } from "../../src/ui/theme.ts"
import { FloatingTabs } from "../../src/features/shell/FloatingTabs.tsx"
import { homeTab, peopleTab } from "../../src/features/shell/tabs.ts"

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
  const feed = path.startsWith("/feed")
  const { store } = useSessionState()
  const unread = homeUnread(store)
  const home = homeTab(store)
  const people = peopleTab(store)
  // The bar takes the theme's colours (as hex: native options don't read CSS variables) and the app's font, so it
  // reads as part of the app rather than stock Material; explicit colours also keep it drawn across a theme switch.
  const scope = useThemeScope()
  const dark = scope.attrs["data-theme"] === "dark"
  const vars = scope.style as Record<string, string | undefined>
  const accent = vars["--accent"] ?? (dark ? "#64b5ef" : "#2a77c5")
  const bar = {
    tabBarStyle: { backgroundColor: dark ? "#0a0a0a" : "#ffffff", shadowColor: dark ? "#27272a" : "#e4e4e7" },
    tabBarActiveTintColor: accent,
    tabBarInactiveTintColor: dark ? "#a1a1aa" : "#66666e",
    tabBarLabelStyle: { fontFamily: "Inter", fontSize: 12, fontWeight: "600" as const },
    tabBarBadgeStyle: { backgroundColor: accent, color: vars["--accent-ink"] ?? "#ffffff" },
    tabBarRepeatedPressBehavior: { popToTop: true, scrollToTop: true },
    // Android draws its own floating bar (FloatingTabs) in place of Material's.
    tabBarHidden: android,
  }
  return (
    <>
      {/* Android: Chats draws its own top bar (title, New as an icon); a native toolbar action there is ALL-CAPS text. */}
      <Stack.Screen
        options={{
          title: settings ? t("tabs.settings") : contacts ? people.label : feed ? t("feed.title") : home.label,
          headerShown: !android,
        }}
      >
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="square.and.pencil"
            hidden={settings || contacts || feed || android}
            onClick={() => setUi({ newOpen: true })}
          >
            {t("newChat")}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      </Stack.Screen>
      <Tabs screenOptions={bar}>
        <Tabs.Screen
          name="index"
          options={{
            title: home.label,
            tabBarIcon: tabIcon(home.icon),
            ...(unread > 0 ? { tabBarBadge: unread } : {}),
          }}
        />
        <Tabs.Screen
          name="feed"
          options={{
            title: t("feed.title"),
            tabBarIcon: tabIcon("megaphone"),
            ...(feedTabShown(store) ? {} : { href: null }),
          }}
        />
        <Tabs.Screen name="contacts" options={{ title: people.label, tabBarIcon: tabIcon(people.icon) }} />
        <Tabs.Screen name="settings" options={{ title: t("tabs.settings"), tabBarIcon: tabIcon("gear") }} />
      </Tabs>
      {android ? <FloatingTabs /> : null}
    </>
  )
}

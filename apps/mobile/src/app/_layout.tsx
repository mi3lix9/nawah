import { useFonts } from "expo-font"
import { Stack } from "expo-router"
import { StatusBar } from "expo-status-bar"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { useEffect, useState } from "react"
import { AccountsProvider, useAccounts } from "../accounts/provider.tsx"
import { SessionProvider } from "../bridge/provider.tsx"
import { ConfirmHost } from "../components/confirm.tsx"
import { Toaster } from "../components/toast.tsx"
import { t } from "../i18n/index.ts"
import { applyFont, FONTS } from "../font.ts"
import { startLocale } from "../locale.ts"
import { useHeaderLook } from "../layout/header.ts"
import { FULL_ON_PHONE } from "../layout/sheets.ts"
import { barColor, isDark } from "../layout/tint.ts"
import { useSizeClass } from "../layout/useSizeClass.ts"
import { loadThemeSettings, useLook } from "../theme.ts"

/** Settings pages and their title keys; titles are read at render, after the locale is set. */
const SETTINGS_PAGES = {
  profile: "mySettings.profile",
  status: "me.status",
  chat: "home.chat",
  language: "me.language",
  computers: "me.computers",
  bots: "me.bots",
  security: "privacy.title",
  contacts: "contacts.title",
  blocked: "blocked.title",
} as const

const Routes = () => {
  const { state, active } = useAccounts()
  const { colors: c, wallpaper } = useLook()
  const header = useHeaderLook()
  const phone = useSizeClass() === "phone"
  // Group headers sit over the wallpapered room: the same glass tint as the tab bar.
  const groupHeader = { headerStyle: { backgroundColor: barColor(c, wallpaper) } }
  if (!state) return null // storage not read yet
  return (
    <Stack screenOptions={header}>
      <Stack.Protected guard={active !== null}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="c/[id]" options={{ title: t("home.chat"), headerShown: false }} />
        <Stack.Screen name="t/[rootId]/index" options={{ title: t("title.thread"), headerShown: false }} />
        <Stack.Screen
          name="t/[rootId]/rename"
          options={{
            presentation: "formSheet",
            headerShown: false,
            sheetAllowedDetents: [0.4, 1],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="forward"
          options={{
            presentation: "formSheet",
            headerShown: false,
            sheetAllowedDetents: [0.75, 1],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="bot-settings/[botId]"
          options={{
            title: t("title.botSettings"),
            presentation: "formSheet",
            sheetAllowedDetents: [0.75, 1],
            headerShown: false,
          }}
        />
        <Stack.Screen name="g/[id]/index" options={{ title: t("title.group"), ...groupHeader }} />
        <Stack.Screen name="g/[id]/r/[roomId]" options={{ title: t("title.room"), ...groupHeader }} />
        <Stack.Screen
          name="g/[id]/menu"
          options={{
            presentation: "formSheet",
            headerShown: false,
            sheetAllowedDetents: "fitToContents",
            sheetGrabberVisible: true,
          }}
        />
        {/* Group settings and its room/Section sheets: full screen on a phone, a form sheet on wider screens. */}
        {FULL_ON_PHONE.map((sheet) => (
          <Stack.Screen
            key={sheet}
            name={`g/[id]/${sheet}`}
            options={
              phone
                ? { presentation: "fullScreenModal", headerShown: false, animation: "slide_from_bottom" }
                : {
                    presentation: "formSheet",
                    headerShown: false,
                    sheetAllowedDetents: [0.6, 1],
                    sheetGrabberVisible: true,
                  }
            }
          />
        ))}
        <Stack.Screen name="compose" options={{ title: t("title.message"), presentation: "fullScreenModal" }} />
        <Stack.Screen name="new" options={{ title: t("title.new"), presentation: "modal" }} />
        <Stack.Screen name="join/[code]" options={{ title: t("title.join") }} />
        <Stack.Screen name="accounts" options={{ title: t("title.accounts"), presentation: "modal" }} />
        {Object.entries(SETTINGS_PAGES).map(([page, title]) => (
          <Stack.Screen key={page} name={`settings/${page}`} options={{ title: t(title) }} />
        ))}
        {/* Each rule's page sets its own title (its key is in the URL). */}
        <Stack.Screen name="settings/privacy/[key]" options={{ title: t("privacy.section") }} />
        <Stack.Screen name="person/[id]" options={{ title: "" }} />
        {/* The person picker and the contact name: form sheets with their own drawn header (forward's). */}
        {["pick-people", "edit-contact/[id]"].map((name) => (
          <Stack.Screen
            key={name}
            name={name}
            options={{
              presentation: "formSheet",
              headerShown: false,
              sheetAllowedDetents: [0.75, 1],
              sheetGrabberVisible: true,
            }}
          />
        ))}
      </Stack.Protected>
      <Stack.Screen name="sign-in" options={{ headerShown: false, presentation: "modal" }} />
      <Stack.Screen
        name="change-server"
        options={{
          title: t("title.server"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.5],
          headerShown: false,
        }}
      />
    </Stack>
  )
}

/** Light or dark status bar text from the theme's page color, so Mono, Clay and dark gradients read right. */
const Bar = () => <StatusBar style={isDark(useLook().colors.bg) ? "light" : "dark"} />

applyFont()

export default function RootLayout() {
  useEffect(() => void loadThemeSettings(), [])
  // A missing font falls back to the system one rather than holding the app.
  const [fonts, fontError] = useFonts(FONTS)
  // Words and layout direction are set once, before anything renders.
  const [ready, setReady] = useState(false)
  useEffect(() => void startLocale().finally(() => setReady(true)), [])
  if (!ready || !(fonts || fontError)) return null
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AccountsProvider>
        <SessionProvider>
          <Bar />
          <Routes />
          <Toaster />
          <ConfirmHost />
        </SessionProvider>
      </AccountsProvider>
    </GestureHandlerRootView>
  )
}

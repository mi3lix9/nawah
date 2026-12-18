import { Stack } from "expo-router"
import { StatusBar } from "expo-status-bar"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import { useEffect, useState } from "react"
import { AccountsProvider, useAccounts } from "../accounts/provider.tsx"
import { SessionProvider } from "../bridge/provider.tsx"
import { Toaster } from "../components/toast.tsx"
import { t } from "../i18n/index.ts"
import { startLocale } from "../locale.ts"
import { loadThemeSettings, useColors } from "../theme.ts"

/** Settings pages and their title keys; titles are read at render, after the locale is set. */
const SETTINGS_PAGES = {
  profile: "mySettings.profile",
  status: "me.status",
  chat: "home.chat",
  language: "me.language",
  computers: "me.computers",
  bots: "me.bots",
  security: "mySettings.security",
} as const

const Routes = () => {
  const { state, active } = useAccounts()
  const c = useColors()
  if (!state) return null // storage not read yet
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: c.bg },
        headerTintColor: c.ink,
        contentStyle: { backgroundColor: c.bg },
      }}
    >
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
        <Stack.Screen name="g/[id]/index" options={{ title: t("title.group") }} />
        <Stack.Screen name="g/[id]/r/[roomId]" options={{ title: t("title.room") }} />
        {["menu", "settings", "invite", "add-room", "add-bot"].map((sheet) => (
          <Stack.Screen
            key={sheet}
            name={`g/[id]/${sheet}`}
            options={{
              presentation: "formSheet",
              headerShown: false,
              sheetAllowedDetents: sheet === "menu" ? "fitToContents" : [0.6, 1],
              sheetGrabberVisible: true,
            }}
          />
        ))}
        <Stack.Screen name="compose" options={{ title: t("title.message"), presentation: "fullScreenModal" }} />
        <Stack.Screen name="new" options={{ title: t("title.new"), presentation: "modal" }} />
        <Stack.Screen name="join/[code]" options={{ title: t("title.join") }} />
        <Stack.Screen name="accounts" options={{ title: t("title.accounts"), presentation: "modal" }} />
        {Object.entries(SETTINGS_PAGES).map(([page, title]) => (
          <Stack.Screen
            key={page}
            name={`settings/${page}`}
            options={{
              title: t(title),
              headerStyle: { backgroundColor: c.surface },
              contentStyle: { backgroundColor: c.surface },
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

export default function RootLayout() {
  useEffect(() => void loadThemeSettings(), [])
  // Words and layout direction are set once, before anything renders.
  const [ready, setReady] = useState(false)
  useEffect(() => void startLocale().finally(() => setReady(true)), [])
  if (!ready) return null
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AccountsProvider>
        <SessionProvider>
          <StatusBar style="auto" />
          <Routes />
          <Toaster />
        </SessionProvider>
      </AccountsProvider>
    </GestureHandlerRootView>
  )
}

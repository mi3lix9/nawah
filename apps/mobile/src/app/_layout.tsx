import { Stack } from "expo-router"
import { StatusBar } from "expo-status-bar"
import { useEffect } from "react"
import { AccountsProvider, useAccounts } from "../accounts/provider.tsx"
import { SessionProvider } from "../bridge/provider.tsx"
import { Toaster } from "../components/toast.tsx"
import { loadThemeSettings, useColors } from "../theme.ts"

const SETTINGS_PAGES = {
  profile: "Profile",
  status: "Status",
  chat: "Chat",
  computers: "My computers",
  bots: "My Bots",
  security: "Security",
}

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
        <Stack.Screen name="c/[id]" options={{ title: "Chat", headerShown: false }} />
        <Stack.Screen name="t/[rootId]/index" options={{ title: "Thread", headerShown: false }} />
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
          name="bot-settings/[botId]"
          options={{
            title: "Bot settings",
            presentation: "formSheet",
            sheetAllowedDetents: [0.75, 1],
            headerShown: false,
          }}
        />
        <Stack.Screen name="g/[id]/index" options={{ title: "Group" }} />
        <Stack.Screen name="g/[id]/r/[roomId]" options={{ title: "Room" }} />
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
        <Stack.Screen name="compose" options={{ title: "Message", presentation: "fullScreenModal" }} />
        <Stack.Screen name="new" options={{ title: "New", presentation: "modal" }} />
        <Stack.Screen name="join/[code]" options={{ title: "Join" }} />
        <Stack.Screen name="accounts" options={{ title: "Accounts", presentation: "modal" }} />
        {Object.entries(SETTINGS_PAGES).map(([page, title]) => (
          <Stack.Screen
            key={page}
            name={`settings/${page}`}
            options={{
              title,
              headerStyle: { backgroundColor: c.surface },
              contentStyle: { backgroundColor: c.surface },
            }}
          />
        ))}
      </Stack.Protected>
      <Stack.Screen name="sign-in" options={{ headerShown: false, presentation: "modal" }} />
      <Stack.Screen
        name="change-server"
        options={{ title: "Server", presentation: "formSheet", sheetAllowedDetents: [0.5], headerShown: false }}
      />
    </Stack>
  )
}

export default function RootLayout() {
  useEffect(() => void loadThemeSettings(), [])
  return (
    <AccountsProvider>
      <SessionProvider>
        <StatusBar style="auto" />
        <Routes />
        <Toaster />
      </SessionProvider>
    </AccountsProvider>
  )
}

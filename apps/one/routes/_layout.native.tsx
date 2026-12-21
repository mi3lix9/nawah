// Native root: theme tokens and direction on the root element, the auth gate, then a native stack: the tabs at its
// root, and every conversation, Group, room, thread and Settings page pushed on top with a header and Back.
import "../src/styles/native.css"
import "../src/styles/app.css"
import { Stack } from "one"
import { useAppearance } from "../src/app/appearance.ts"
import { Gate } from "../src/app/Gate.tsx"
import { ToastHost } from "../src/ui/index.ts"
import { ThemeContext } from "../src/ui/theme.ts"
import { OverlayHost } from "../src/ui/OverlayHost"
import { SheetHost } from "../src/features/group/SheetHost.tsx"
import { StoryHost } from "../src/features/stories/StoryHost.tsx"
import { t } from "../src/i18n.ts"
import { SessionProvider } from "../src/session/provider.tsx"

export default function RootLayout() {
  const { attrs, vars, scheme } = useAppearance()
  return (
    <div
      {...attrs}
      className="flex h-full flex-1 flex-col bg-[var(--bg)] text-[var(--ink)]"
      style={{ ...vars, colorScheme: scheme }}
    >
      <ThemeContext value={{ style: { ...vars, colorScheme: scheme }, attrs: { ...attrs } }}>
        <ToastHost>
          <SessionProvider>
            <Gate>
              {/* Android draws a header only when asked; its bar takes the page's --bg (tokens.css), as a hex. */}
              <Stack
                screenOptions={{
                  headerShown: true,
                  headerStyle: { backgroundColor: scheme === "dark" ? "#0a0a0a" : "#ffffff" },
                }}
              >
                <Stack.Screen name="settings/[page]" options={{ title: t("tabs.settings") }} />
              </Stack>
              <SheetHost />
              <StoryHost />
            </Gate>
            <OverlayHost />
          </SessionProvider>
        </ToastHost>
      </ThemeContext>
    </div>
  )
}

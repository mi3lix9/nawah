// The native document: theme tokens, direction and layout on the root element (the web's is <html>, _layout.web.tsx), then
// the same gate and the same shell.
import "../src/styles/native.css"
import "../src/styles/app.css"
import { palette } from "@nawah/ui/tokens"
import { Slot, usePathname } from "one"
import { useAppearance } from "../src/app/appearance.ts"
import { useFieldDirection, useWindowColor, useWindowDirection } from "../src/app/device"
import { averageOf, overWallpaper } from "../src/app/ground.ts"
import { Gate } from "../src/app/Gate.tsx"
import { useUi } from "../src/app/ui.ts"
import { Shell } from "../src/app/Shell.tsx"
import { useReducedMotion } from "../src/motion/index.ts"
import { SessionProvider } from "../src/session/provider.tsx"
import { ToastHost } from "../src/ui/index.ts"
import { PageBehind } from "../src/ui/PageBehind.tsx"
import { OverlayHost } from "../src/ui/OverlayHost"
import { ThemeContext } from "../src/ui/theme.ts"

export default function RootLayout() {
  const { attrs, vars, scheme } = useAppearance()
  const pathname = usePathname()
  useReducedMotion()
  useWindowDirection(attrs.dir)
  const field = useFieldDirection(attrs.dir)
  const { bg } = palette[scheme]
  useWindowColor(
    overWallpaper(pathname) ? averageOf(vars["--wallpaper"], bg) : bg,
    scheme,
    useUi((u) => u.theme !== "system"),
  )
  return (
    <div
      {...attrs}
      {...field}
      className="flex h-full flex-1 flex-col bg-[var(--bg)] text-[var(--ink)]"
      style={{ ...vars, colorScheme: scheme }}
    >
      <ThemeContext value={{ style: { ...vars, colorScheme: scheme }, attrs: { ...attrs } }}>
        <ToastHost>
          <SessionProvider>
            <PageBehind>
              {/* The component kit's gallery stands alone. */}
              {pathname === "/kit" ? (
                <Slot />
              ) : (
                <Gate>
                  <Shell />
                </Gate>
              )}
            </PageBehind>
            <OverlayHost />
          </SessionProvider>
        </ToastHost>
      </ThemeContext>
    </div>
  )
}

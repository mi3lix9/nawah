// Web root: the document, the self-hosted fonts, theme and locale on <html>, then the auth gate and the shell.
// Inter for Latin, IBM Plex Sans Arabic for Arabic (the same pair Android bundles, src/styles/native.css); each file
// splits by unicode-range, so the browser loads only what a page uses.
import "@fontsource/inter/400.css"
import "@fontsource/inter/500.css"
import "@fontsource/inter/600.css"
import "@fontsource/inter/700.css"
import "@fontsource/ibm-plex-sans-arabic/400.css"
import "@fontsource/ibm-plex-sans-arabic/500.css"
import "@fontsource/ibm-plex-sans-arabic/600.css"
import "@fontsource/ibm-plex-sans-arabic/700.css"
import "../src/styles/app.css"
import "../src/styles/browser.web.css"
import "../src/app/shell.web.css"
import { Slot, usePathname } from "one"
import { useEffect } from "react"
import { useAppearance } from "../src/app/appearance.ts"
import { Gate } from "../src/app/Gate.tsx"
import { ToastHost } from "../src/ui/index.ts"
import { replace } from "../src/app/nav.ts"
import { Shell } from "../src/app/Shell.tsx"
import { OverlayHost } from "../src/ui/OverlayHost"
import { useReducedMotion } from "../src/motion/index.ts"
import { SessionProvider } from "../src/session/provider.tsx"

export default function RootLayout() {
  const { attrs, vars } = useAppearance()
  const pathname = usePathname()
  useReducedMotion()
  // Old hash links (#/c/…) from apps/web open the same page.
  useEffect(() => {
    // Keeps the page's query (?fake=1) unless the hash route has its own.
    const to = location.hash.slice(1)
    if (to.startsWith("/")) void replace(to.includes("?") ? to : to + location.search)
  }, [])
  // No browser context menu anywhere: the app draws its own menus where it has one (as apps/web did).
  useEffect(() => {
    const off = (e: Event) => e.preventDefault()
    document.addEventListener("contextmenu", off)
    return () => document.removeEventListener("contextmenu", off)
  }, [])
  return (
    <html {...attrs} style={vars}>
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"
        />
        <title>Nawah</title>
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0a0a0a" />
      </head>
      <body>
        <ToastHost>
          <SessionProvider>
            {/* The component kit's gallery stands alone. */}
            {pathname === "/kit" ? (
              <Slot />
            ) : (
              <Gate>
                <Shell />
              </Gate>
            )}
            {/* Full-screen layers (the attach sheet, the media viewer) draw here, above the shell; empty, it takes no taps. */}
            <div className="pointer-events-none fixed inset-0 z-50">
              <OverlayHost />
            </div>
          </SessionProvider>
        </ToastHost>
      </body>
    </html>
  )
}

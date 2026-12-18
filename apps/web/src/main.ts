// Self-hosted font: IBM Plex Sans Arabic for both scripts; its Latin is drawn to match the Arabic.
// Each file splits by unicode-range, so the browser loads only the subsets a page uses.
import "@fontsource/ibm-plex-sans-arabic/400.css"
import "@fontsource/ibm-plex-sans-arabic/500.css"
import "@fontsource/ibm-plex-sans-arabic/600.css"
import "@fontsource/ibm-plex-sans-arabic/700.css"
import "./styles.css"
import { layerReal, parseRecent } from "@nawah/client"
import { resolveLocale } from "@nawah/ui"
import { Effect, Layer } from "effect"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { App } from "./app/App.ts"
import type { LocalePref, Theme } from "./app/model.ts"
import { applyTheme, savedChatTheme } from "./platform/theme.ts"
import { savedWallpaperImage, showWallpaperImage } from "./platform/wallpaper.ts"
import { AppRoute } from "./app/route.ts"
import { localTokens, readPref } from "./client/session.ts"
import { serverUrl } from "./platform/serverUrl.ts"
import { applyLocale } from "./platform/locale.ts"
import { isT3Desktop } from "./platform/t3.ts"

// No browser context menu anywhere: the app draws its own menus where it has one.
document.addEventListener("contextmenu", (e) => e.preventDefault())

const fake = new URLSearchParams(location.search).has("fake") || import.meta.env["VITE_FAKE"] === "1"
const pref = readPref("theme")
const theme: Theme = pref === "light" || pref === "dark" ? pref : "system"
const chatTheme = savedChatTheme()
applyTheme(theme, chatTheme)
const wallpaperImage = savedWallpaperImage()
showWallpaperImage(wallpaperImage)
// The locale is set once, before mount: every view and message reads it; changing it reloads the page.
const localePref = readPref("locale")
const localeChoice: LocalePref = localePref === "en" || localePref === "ar" ? localePref : "system"
const locale = resolveLocale(localePref, navigator.languages)
applyLocale(document.documentElement, locale)
const listWidth = Number(readPref("listWidth")) || 340
const listPinned = readPref("listPinned") !== "0"
const threadWidth = Number(readPref("threadWidth")) || undefined
const recentEmoji = parseRecent(readPref("emoji.recent"))
const membersOpen = readPref("membersOpen") !== "0"

// Only the fake is a dynamic import, so it stays out of the production bundle unless the flag is set.
const backend: Promise<Layer.Layer<never>> = fake
  ? import("@nawah/client/fake").then(
      // `?nobucket` plays a server without S3_*: setting a Group photo fails.
      (m) =>
        m.layerFake(
          new m.FakeDb(Date.now, { photoBucket: !new URLSearchParams(location.search).has("nobucket") }),
        ) as Layer.Layer<never>,
    )
  : Promise.resolve(
      layerReal(
        serverUrl({ env: import.meta.env["VITE_NAWAH_URL"], origin: location.origin, t3: isT3Desktop() }),
        localTokens,
      ) as Layer.Layer<never>,
    )

const props = Router.props(AppRoute).pipe(
  Effect.map(({ route }) => ({
    route,
    sessionId: crypto.randomUUID().slice(0, 8),
    theme,
    chatTheme,
    ...(wallpaperImage ? { wallpaperImage } : {}),
    locale: localeChoice,
    listWidth,
    listPinned,
    ...(threadWidth ? { threadWidth } : {}),
    windowWidth: innerWidth,
    mobile: matchMedia("(max-width: 767px)").matches,
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    t3: isT3Desktop(),
    recentEmoji,
    membersOpen,
  })),
)

void backend.then((client) =>
  // TODO: App's requirements widen to `any` in tsc (not in any update handler or subscription); every service is
  // provided here and the app runs, so pin the type until the source is found.
  (BrowserHost.mount(App, props, document.getElementById("app")!) as Layer.Layer<never, never, Router.Router>).pipe(
    Layer.provide([BrowserRouter.layerHash({ routes: AppRoute }), client]),
    Layer.launch,
    Effect.runFork,
  ),
)

// Installable PWA: the service worker caches the app shell. T3 desktop serves the build from t3code://, where
// service workers don't exist.
if (!isT3Desktop()) void import("virtual:pwa-register").then(({ registerSW }) => registerSW({ immediate: true }))

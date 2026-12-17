import "./styles.css"
import { layerReal, parseRecent } from "@nawah/client"
import { resolveLocale } from "@nawah/ui"
import { Effect, Layer } from "effect"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { App } from "./app/App.ts"
import type { LocalePref, Theme } from "./app/model.ts"
import { applyTheme, savedChatTheme } from "./platform/theme.ts"
import { AppRoute } from "./app/route.ts"
import { localTokens, readPref } from "./client/session.ts"
import { serverUrl } from "./platform/serverUrl.ts"
import { applyLocale } from "./platform/locale.ts"
import { isT3Desktop } from "./platform/t3.ts"

const fake = new URLSearchParams(location.search).has("fake") || import.meta.env["VITE_FAKE"] === "1"
const pref = readPref("theme")
const theme: Theme = pref === "light" || pref === "dark" ? pref : "system"
const chatTheme = savedChatTheme()
applyTheme(theme, chatTheme)
// The locale is set once, before mount: every view and message reads it; changing it reloads the page.
const localePref = readPref("locale")
const localeChoice: LocalePref = localePref === "en" || localePref === "ar" ? localePref : "system"
const locale = resolveLocale(localePref, navigator.languages)
applyLocale(document.documentElement, locale)
const listWidth = Number(readPref("listWidth")) || 340
const listPinned = readPref("listPinned") === "1"
const threadWidth = Number(readPref("threadWidth")) || undefined
const recentEmoji = parseRecent(readPref("emoji.recent"))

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
    locale: localeChoice,
    listWidth,
    listPinned,
    ...(threadWidth ? { threadWidth } : {}),
    windowWidth: innerWidth,
    mobile: matchMedia("(max-width: 767px)").matches,
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    t3: isT3Desktop(),
    recentEmoji,
  })),
)

void backend.then((client) =>
  BrowserHost.mount(App, props, document.getElementById("app")!).pipe(
    Layer.provide([BrowserRouter.layerHash({ routes: AppRoute }), client]),
    Layer.launch,
    Effect.runFork,
  ),
)

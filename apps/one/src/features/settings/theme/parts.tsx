// Themes to pick by look: each tile is a small chat drawn with that theme's own colors. Used on the Theme page and in My account.
import { themeName } from "@nawah/client"
import {
  encodeTheme,
  type NawahTheme,
  PRESETS,
  type Scheme,
  startTheme,
  themeTokens,
  wallpaperBackground,
} from "@nawah/ui/theme"
import { useSystemScheme } from "one"
import { type ReactNode, useMemo } from "react"
import { setUi, useUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { cn, Icon, KeepLive, press, Segmented, useRadios } from "../../../ui/index.ts"
import { markSaved } from "../save.ts"
import { pickTheme } from "./edit.ts"
import { RADIOS } from "../../../ui/radio.ts"

export const useScheme = (): Scheme => {
  const mode = useUi((u) => u.theme)
  const system = useSystemScheme()
  return mode === "system" ? system : mode
}

/** The ready themes, the server owner's own first. */
export const useThemes = () => {
  const { accent } = useSessionState().store.server.rules
  return useMemo(() => (accent === null ? PRESETS : [startTheme(accent), ...PRESETS]), [accent])
}

/** Working out a theme's colors takes a moment, and a page shows fifteen. */
const known = new Map<string, ReturnType<typeof themeTokens>>()
const tokensOf = (theme: NawahTheme, scheme: Scheme) => {
  const key = `${scheme}${encodeTheme(theme)}`
  const had = known.get(key)
  if (had) return had
  if (known.size > 60) known.clear()
  const tokens = themeTokens(theme, scheme)
  known.set(key, tokens)
  return tokens
}

/** Light, Dark or System. */
export const ModeChoice = () => (
  <Segmented
    label={t("lightOrDark")}
    value={useUi((u) => u.theme)}
    options={[
      { value: "light", label: t("me.light") },
      { value: "dark", label: t("me.dark") },
      { value: "system", label: t("me.system") },
    ]}
    onPick={(theme) => {
      setUi({ theme })
      markSaved()
    }}
  />
)

/** A picture with its name under it: one of a radio group. `radio`: from `useRadios`. */
export const Tile = ({
  name,
  on,
  radio,
  tall = false,
  background,
  className,
  children,
}: {
  name: string
  on: boolean
  radio: object
  tall?: boolean
  background: string
  className?: string
  children?: ReactNode
}) => (
  <button
    {...radio}
    className={cn(
      "flex min-w-0 flex-col items-stretch gap-1 rounded-control border-2 p-0.5 pb-1 text-center",
      on ? "border-accent" : "border-transparent",
      press,
      className,
    )}
  >
    <span
      aria-hidden="true"
      className={cn(
        "flex flex-col justify-center gap-1.5 overflow-hidden rounded-control border border-rule px-2",
        tall ? "h-23" : "h-19",
      )}
      style={{ background }}
    >
      {children}
    </span>
    <span
      className={cn(
        "flex min-h-6 items-center justify-center gap-1 text-aside leading-tight wrap-anywhere",
        on ? "font-bold text-accent-text" : "text-ink",
      )}
    >
      {on ? <Icon name="check" size={14} /> : null}
      {name}
    </span>
  </button>
)

const sameTheme = (a: NawahTheme, b: NawahTheme) => encodeTheme(a) === encodeTheme(b)

/** The ready themes: a row to scroll in My account (`row`), a grid on the page. */
const Themes = ({ row = false }: { row?: boolean }) => {
  const themes = useThemes()
  const theme = useUi((u) => u.chatTheme)
  const scheme = useScheme()
  const names = themes.map((p) => p.name)
  const at = themes.find((p) => sameTheme(p, theme))?.name ?? null
  const radio = useRadios(names, at, (name) => pickTheme(themes.find((p) => p.name === name)!))
  return (
    <div
      role={RADIOS}
      aria-label={t("set.readyThemes")}
      className={cn(
        "gap-2 px-1 py-1",
        row ? "flex overflow-x-auto" : "grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))]",
      )}
    >
      {row ? <KeepLive /> : null}
      {themes.map((p, i) => {
        const tk = tokensOf(p, scheme)
        return (
          <Tile
            key={p.name}
            name={themeName(p.name)}
            on={p.name === at}
            radio={radio(i)}
            background={wallpaperBackground(tk, null, 110).replace("var(--bg)", tk.bg ?? "var(--bg)")}
            {...(row ? { className: "w-22 shrink-0" } : {})}
          >
            <span className="h-4 w-3/5 self-start rounded-pill" style={{ background: tk.bubble }} />
            <span className="h-4 w-1/2 self-end rounded-pill" style={{ background: tk["bubble-me-bg"] }} />
          </Tile>
        )
      })}
    </div>
  )
}
export const ThemeRow = () => <Themes row />
export const ThemeGrid = () => <Themes />

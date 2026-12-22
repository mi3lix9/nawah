// Port of apps/web/src/features/settings/theme.ts: Settings › Chat. Borrowed from Telegram's chat theme picker: every
// choice is a small chat (wallpaper, one incoming bubble, one of mine) drawn with that theme's own tokens, so you pick
// by look. Choices go to `ui` (persisted per device); src/app/appearance.ts puts them on the root.
import { themeName } from "@nawah/client"
import {
  customTheme,
  DEFAULT_INTENSITY,
  encodeTheme,
  type NawahTheme,
  parseTheme,
  PATTERN_IDS,
  type PatternId,
  PRESETS,
  type Scheme,
  SERVER_THEME,
  startTheme,
  themeTokens,
  type Wallpaper,
  WALLPAPERS,
  wallpaperBackground,
} from "@nawah/ui/theme"
import { One, useSystemScheme } from "one"
import { Option } from "effect"
import { type ReactNode, useState } from "react"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, Textarea, useToast } from "../../ui/index.ts"
import { ColorInput } from "./ColorInput.tsx"
import { pickWallpaper } from "./photo.ts"
import { RangeInput } from "./RangeInput.tsx"

type Rotation = NonNullable<NawahTheme["wallpaper"]>["rotation"]

/** A small chat in `theme`: its wallpaper (or this device's photo, or the plain background), a bubble from someone,
 *  one of mine. */
export const ThemePreview = ({
  theme,
  scheme,
  big = false,
  image = null,
}: {
  theme: NawahTheme
  scheme: Scheme
  big?: boolean
  image?: string | null
}) => {
  const tk = themeTokens(theme, scheme)
  const bubble = "max-w-[75%] rounded-xl px-2.5 py-1 leading-snug"
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex flex-col justify-end gap-1.5 overflow-hidden rounded-xl border border-[var(--rule)] p-2.5",
        big ? "h-48 rounded-lg border-0 p-4 text-sm" : "h-24 text-[11px]",
      )}
      style={{ background: wallpaperBackground(tk, image, big ? 288 : 144) }}
    >
      <div
        className={cn(bubble, "self-start rounded-ss-md")}
        style={{ background: tk["surface-2"] ?? "var(--surface-2)", color: tk.ink ?? "var(--ink)" }}
      >
        {big ? t("previewAsk") : t("previewHi")}
      </div>
      <div
        className={cn(bubble, "self-end rounded-se-md")}
        style={{ background: tk["bubble-me-bg"], color: tk["bubble-me-ink"] }}
      >
        {big ? t("previewAnswer") : t("previewHello")}
      </div>
    </div>
  )
}

/** Edits a theme: any change makes it "Custom". */
const custom = (th: NawahTheme, patch: Partial<NawahTheme>): NawahTheme => customTheme(th, { ...th, ...patch })
const without = <A,>(xs: ReadonlyArray<A>, i: number) => xs.filter((_, j) => j !== i)
const swap = <A,>(xs: ReadonlyArray<A>, i: number, x: A) => xs.map((y, j) => (j === i ? x : y))
const setTheme = (chatTheme: NawahTheme) => setUi({ chatTheme })

const COLOR_WORDS = {
  bubble: { nth: "bubbleColor", remove: "removeBubbleColor", add: "addBubbleColor" },
  wallpaper: { nth: "wallpaperColor", remove: "removeWallpaperColor", add: "addWallpaperColor" },
} as const

/** 1–4 colors with Add (from the last color, or `first`) and Remove; removing the last one hands back `[]`. */
const Colors = ({
  name,
  colors,
  first,
  set,
}: {
  name: keyof typeof COLOR_WORDS
  colors: ReadonlyArray<string>
  first: string
  set: (colors: ReadonlyArray<string>) => void
}) => (
  <div className="flex flex-wrap items-center gap-2">
    {colors.map((c, i) => (
      <span
        key={`${name}${i}`}
        className="inline-flex items-center gap-0.5 rounded-md bg-[var(--surface-2)] p-1 pe-1.5"
      >
        <ColorInput
          label={t(COLOR_WORDS[name].nth, { n: i + 1 })}
          value={c}
          onChange={(v) => set(swap(colors, i, v))}
        />
        <button
          type="button"
          aria-label={t(COLOR_WORDS[name].remove, { n: i + 1 })}
          className="rounded-sm p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          onClick={() => set(without(colors, i))}
        >
          <Icon name="close" size={13} />
        </button>
      </span>
    ))}
    {colors.length < 4 ? (
      <Button
        variant="ghost"
        className="text-sm"
        aria-label={t(COLOR_WORDS[name].add)}
        onClick={() => set([...colors, colors.at(-1) ?? first])}
      >
        <Icon name="plus" size={15} />
        {colors.length === 0 ? t("common.add") : t("addColor")}
      </Button>
    ) : null}
  </div>
)

const card = "rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs"
const heading = "px-1 pb-2 text-[13px] font-medium text-[var(--muted)]"
const hint = "px-1 pt-2 text-xs leading-relaxed text-[var(--muted)]"

/** One line of a card: a label (and a small note) beside its controls; stacks on phones. */
const Line = ({ name, note, children }: { name: string; note?: string | null; children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--rule)] px-3.5 py-3 last:border-b-0">
    <p className="min-w-32 flex-1 text-sm font-semibold">
      {name}
      {note ? <span className="block text-xs font-normal text-[var(--muted)]">{note}</span> : null}
    </p>
    {children}
  </div>
)

const useScheme = (): Scheme => {
  const mode = useUi((u) => u.theme)
  const system = useSystemScheme()
  return mode === "system" ? system : mode
}

export const ThemePage = () => {
  const theme = useUi((u) => u.chatTheme)
  const mode = useUi((u) => u.theme)
  const image = useUi((u) => u.wallpaperImage)
  const scheme = useScheme()
  const current = encodeTheme(theme)
  const toast = useToast()
  const { accent } = useSessionState().store.server.rules
  // Going back to the server's accent: the first tile, where the owner set one.
  const themes = accent === null ? PRESETS : [startTheme(accent), ...PRESETS]
  const [paste, setPaste] = useState<string | null>(null)
  const [pasteError, setPasteError] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-6">
      {/* Telegram's big live chat on top: every change below shows here first. */}
      <div className={cn(card, "p-1.5")}>
        <ThemePreview theme={theme} scheme={scheme} big image={image} />
      </div>
      <section aria-label={t("themes")}>
        <h3 className={heading}>{t("themes")}</h3>
        {/* A wrapping grid, so the last theme is never cut off (either direction). */}
        <div
          role="radiogroup"
          aria-label={t("chatTheme")}
          className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2 pt-1 pb-2"
        >
          {themes.map((p) => {
            const on = encodeTheme(p) === current
            return (
              <button
                key={p.name}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={themeName(p.name)}
                className={cn(
                  "flex min-w-0 flex-col gap-1.5 rounded-lg p-1 text-start transition-colors",
                  on ? "outline-2 -outline-offset-2 outline-[var(--accent)]" : "hover:bg-[var(--hover)]",
                )}
                onClick={() => setTheme(p)}
              >
                <ThemePreview theme={p} scheme={scheme} />
                <span
                  className={cn(
                    "flex items-center justify-center gap-1 px-1 text-xs",
                    on && "font-semibold text-[var(--accent)]",
                  )}
                >
                  {on ? <Icon name="check" size={12} /> : null}
                  {themeName(p.name)}
                </span>
              </button>
            )
          })}
        </div>
      </section>
      <section aria-label={t("lightOrDark")}>
        <h3 className={heading}>{t("lightOrDark")}</h3>
        {/* shadcn Tabs: a muted track, the chosen one raised on the page color. */}
        <div
          role="radiogroup"
          aria-label={t("lightOrDark")}
          className="inline-flex w-full rounded-lg bg-[var(--surface-2)] p-[3px] sm:w-auto"
        >
          {(
            [
              ["light", "me.light", "sun"],
              ["dark", "me.dark", "moon"],
              ["system", "me.system", "laptop"],
            ] as const
          ).map(([m, name, icon]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={cn(
                "inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-4 text-sm font-medium transition-colors sm:flex-none",
                mode === m
                  ? "bg-[var(--bg)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--ink)]",
              )}
              onClick={() => setUi({ theme: m })}
            >
              <Icon name={icon} size={15} />
              {t(name)}
            </button>
          ))}
        </div>
        <p className={hint}>{t("lightDarkHint")}</p>
      </section>
      <WallpaperSection scheme={scheme} />
      <section aria-label={t("customTheme")}>
        <h3 className={heading}>{t("mySettings.custom")}</h3>
        <div className={card}>
          <Line name={t("mySettings.accent")}>
            <ColorInput
              label={t("accentColor")}
              value={theme.accent}
              onChange={(v) => setTheme(custom(theme, { accent: v }))}
            />
          </Line>
          <Line
            name={t("myBubbles")}
            note={theme.bubble || theme.light?.bubble || theme.dark?.bubble ? null : t("sameAsAccent")}
          >
            <Colors
              name="bubble"
              colors={theme.bubble ?? []}
              first={theme.accent}
              set={(colors) => {
                const { bubble: _, ...rest } = theme
                setTheme(customTheme(theme, colors.length ? { ...rest, bubble: colors } : rest))
              }}
            />
          </Line>
        </div>
      </section>
      <section aria-label={t("shareTheme")}>
        <h3 className={heading}>{t("shareTheme")}</h3>
        <div className={cn(card, "flex flex-col gap-3 p-3.5")}>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                void One.Clipboard.setString(current).then((ok) => toast(ok ? t("common.copied") : t("copyFailed")))
              }
            >
              <Icon name="copy" size={15} />
              {t("mySettings.copyTheme")}
            </Button>
            <Button
              variant="secondary"
              aria-expanded={paste !== null}
              onClick={() => {
                setPaste(paste === null ? "" : null)
                setPasteError(null)
              }}
            >
              <Icon name="file" size={15} />
              {t("mySettings.pasteTheme")}
            </Button>
          </div>
          {paste === null ? null : (
            <form
              aria-label={t("mySettings.pasteTheme")}
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                const parsed = parseTheme(paste)
                if (Option.isNone(parsed)) return setPasteError(t("themeNotJson"))
                // A pasted theme is a choice, also one copied from a server's own.
                setTheme(parsed.value.name === SERVER_THEME ? { ...parsed.value, name: "Custom" } : parsed.value)
                setPaste(null)
              }}
            >
              <Textarea
                aria-label={t("themeJson")}
                rows={6}
                spellCheck={false}
                placeholder='{ "v": 1, … }'
                dir="ltr"
                className="w-full rounded-md border border-[var(--rule)] bg-transparent p-3 font-mono text-xs shadow-xs outline-none focus:border-[var(--accent)]"
                value={paste}
                onChange={(e) => {
                  setPaste(e.currentTarget.value)
                  setPasteError(null)
                }}
              />
              {pasteError ? (
                <p role="alert" className="rounded-md bg-[var(--warn-soft)] px-3 py-2 text-sm">
                  {pasteError}
                </p>
              ) : null}
              <Button variant="primary" className="self-start" type="submit" disabled={paste.trim() === ""}>
                {t("applyTheme")}
              </Button>
            </form>
          )}
        </div>
        <p className={hint}>{t("shareThemeHint")}</p>
      </section>
    </div>
  )
}

// ── Wallpaper ───────────────────────────────────────────────────────────────
// Telegram's chat backgrounds (ready tiles, a pattern over a soft gradient, a strength slider, a photo from a file)
// with WhatsApp's dark-mode dimming built in. Every control changes the big preview above at once.

const PATTERN_WORDS = {
  chat: "patternChat",
  tech: "patternTech",
  nature: "patternNature",
  shapes: "patternShapes",
  space: "patternSpace",
} as const

const tileClass = (on: boolean) =>
  cn(
    "relative aspect-[3/4] overflow-hidden rounded-lg border border-[var(--rule)] transition-shadow",
    on
      ? "outline-2 outline-offset-2 outline-[var(--accent)]"
      : "hover:shadow-md focus-visible:outline-2 focus-visible:outline-[var(--accent)]",
  )

const Check = () => (
  <span className="absolute end-1.5 bottom-1.5 grid h-5 w-5 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)]">
    <Icon name="check" size={12} />
  </span>
)

/** The theme with another wallpaper (or none); it becomes "Custom". */
const withWallpaper = (theme: NawahTheme, w: Wallpaper | null): NawahTheme => {
  const { wallpaper: _, ...rest } = theme
  return custom(rest, w ? { wallpaper: w } : {})
}

const WallpaperSection = ({ scheme }: { scheme: Scheme }) => {
  const theme = useUi((u) => u.chatTheme)
  const image = useUi((u) => u.wallpaperImage)
  const [error, setError] = useState<string | null>(null)
  const wall = theme.wallpaper
  const same = (w: Wallpaper | undefined) => JSON.stringify(w ?? null) === JSON.stringify(wall ?? null)

  const pick = (w: Wallpaper | null) => {
    setError(null)
    setUi({ chatTheme: withWallpaper(theme, w), wallpaperImage: null })
  }
  const upload = async () => {
    setError(null)
    const r = await pickWallpaper().catch(() => ({ problem: "tooBig" as const }))
    if (!r) return
    if ("problem" in r) setError(t(r.problem === "notImage" ? "wallpaperNotImage" : "wallpaperTooBig"))
    else setUi({ wallpaperImage: r.data })
  }
  const tile = (w: Wallpaper | null, name: string) => {
    const on = image === null && same(w ?? undefined)
    return (
      <button
        key={name}
        type="button"
        role="radio"
        aria-checked={on}
        aria-label={name}
        className={tileClass(on)}
        style={{
          background: w ? wallpaperBackground(themeTokens({ ...theme, wallpaper: w }, scheme), null, 120) : "var(--bg)",
        }}
        onClick={() => pick(w)}
      >
        {w ? null : (
          <span className="absolute inset-0 grid place-items-center text-xs text-[var(--muted)]">{t("none")}</span>
        )}
        {on ? <Check /> : null}
      </button>
    )
  }
  const setPattern = (p: PatternId | null) => {
    const base = wall ?? { colors: [themeTokens(theme, "light")["accent-soft"]], rotation: 0 as const }
    const { pattern: _, intensity, ...fill } = base
    setTheme(withWallpaper(theme, p ? { ...fill, pattern: p, intensity: intensity ?? DEFAULT_INTENSITY } : fill))
  }
  const chip = (p: PatternId | null) => {
    const on = (wall?.pattern ?? null) === p
    const tk = themeTokens(
      { ...theme, wallpaper: { ...(wall ?? { colors: ["#eeeeee"], rotation: 0 }), ...(p ? { pattern: p } : {}) } },
      scheme,
    )
    return (
      <button
        key={p ?? "none"}
        type="button"
        role="radio"
        aria-checked={on}
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-md border ps-1 pe-3 text-sm transition-colors",
          on
            ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--ink)]"
            : "border-[var(--rule)] hover:bg-[var(--hover)]",
        )}
        onClick={() => setPattern(p)}
      >
        <span
          aria-hidden="true"
          className="h-7 w-7 rounded-full border border-[var(--rule)]"
          style={{ background: p ? wallpaperBackground(tk, null, 56) : "var(--bg)" }}
        />
        {p ? t(PATTERN_WORDS[p]) : t("none")}
      </button>
    )
  }
  return (
    <section aria-label={t("wallpaper")}>
      <h3 className={heading}>{t("wallpaper")}</h3>
      <div className={card}>
        <div
          role="radiogroup"
          aria-label={t("wallpaper")}
          className="grid grid-cols-4 gap-2.5 border-b border-[var(--rule)] p-3.5 sm:grid-cols-7"
        >
          {tile(null, t("none"))}
          {WALLPAPERS.map((w) => tile(w.wallpaper, t("wallpaperNamed", { name: themeName(w.name) })))}
          {image ? (
            <div
              role="radio"
              aria-checked
              aria-label={t("myPhoto")}
              tabIndex={0}
              className={tileClass(true)}
              style={{ background: `url("${image}") center / cover no-repeat` }}
            >
              <Check />
            </div>
          ) : null}
          <button
            type="button"
            aria-label={t("uploadPhoto")}
            className={cn(
              tileClass(false),
              "flex cursor-pointer flex-col items-center justify-center gap-1 border-dashed p-1 text-center text-[11px] leading-tight text-[var(--muted)] hover:text-[var(--ink)]",
            )}
            onClick={() => void upload()}
          >
            <Icon name="image" size={18} />
            {t("uploadPhoto")}
          </button>
        </div>
        {error ? (
          <p role="alert" className="mx-3.5 mt-3 rounded-md bg-[var(--warn-soft)] px-3 py-2 text-sm">
            {error}
          </p>
        ) : null}
        {image ? (
          <Line name={t("myPhoto")} note={t("wallpaperPhotoHint")}>
            <Button variant="ghost" className="text-sm" onClick={() => setUi({ wallpaperImage: null })}>
              <Icon name="trash" size={15} />
              {t("removeWallpaperPhoto")}
            </Button>
          </Line>
        ) : (
          <>
            <Line name={t("pattern")}>
              <div role="radiogroup" aria-label={t("pattern")} className="flex max-w-full flex-wrap gap-1.5">
                {chip(null)}
                {PATTERN_IDS.map(chip)}
              </div>
            </Line>
            {wall?.pattern ? (
              <Line name={t("patternStrength")}>
                <RangeInput
                  label={t("patternStrength")}
                  value={wall.intensity ?? DEFAULT_INTENSITY}
                  onChange={(intensity) => setTheme(withWallpaper(theme, { ...wall, intensity }))}
                />
              </Line>
            ) : null}
            <Line name={t("wallpaperColors")} note={wall ? null : t("none")}>
              <div className="flex flex-wrap items-center gap-2">
                <Colors
                  name="wallpaper"
                  colors={wall?.colors ?? []}
                  first={themeTokens(theme, "light")["accent-soft"]}
                  set={(colors) =>
                    setTheme(withWallpaper(theme, colors.length ? { ...(wall ?? { rotation: 0 }), colors } : null))
                  }
                />
                {wall && wall.colors.length === 2 ? (
                  <Button
                    variant="ghost"
                    className="text-sm"
                    aria-label={t("rotateWallpaper", { deg: wall.rotation })}
                    onClick={() =>
                      setTheme(withWallpaper(theme, { ...wall, rotation: ((wall.rotation + 45) % 360) as Rotation }))
                    }
                  >
                    <Icon name="expand" size={15} />
                    {`${wall.rotation}°`}
                  </Button>
                ) : null}
              </div>
            </Line>
          </>
        )}
      </div>
      <p className={hint}>{t("wallpaperPhotoHint")}</p>
    </section>
  )
}

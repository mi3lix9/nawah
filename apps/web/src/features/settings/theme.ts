// Settings › Chat › Theme. Borrowed from Telegram's chat theme picker: every choice is a small chat
// (wallpaper, one incoming bubble, one of mine) drawn with that theme's own tokens, so you pick by look.
import { themeName } from "@nawah/client"
import { Button, Icon } from "@nawah/ui"
import {
  DEFAULT_INTENSITY,
  encodeTheme,
  type NawahTheme,
  PATTERN_IDS,
  type PatternId,
  customTheme,
  PRESETS,
  type Scheme,
  themeTokens,
  type Wallpaper,
  WALLPAPERS,
  wallpaperBackground,
} from "@nawah/ui/theme"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model, Theme } from "../../app/model.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>
type Rotation = NonNullable<NawahTheme["wallpaper"]>["rotation"]

export const schemeOf = (model: Model): Scheme =>
  model.ui.theme === "system" ? (model.dark ? "dark" : "light") : model.ui.theme

/** A small chat in `theme`: its wallpaper (or this device's photo, or the plain background), a bubble from someone,
 *  one of mine. */
export const ThemePreview = (h: H, theme: NawahTheme, scheme: Scheme, big = false, image: string | null = null) => {
  const tk = themeTokens(theme, scheme)
  const bubble = "max-w-[75%] rounded-xl px-2.5 py-1 leading-snug"
  return h.div
    .attr("aria-hidden", "true")
    .class(
      "flex flex-col justify-end gap-1.5 overflow-hidden rounded-xl border border-[var(--rule)] p-2.5",
      big ? "h-48 rounded-lg border-0 p-4 text-sm" : "h-24 text-[11px]",
    )
    .style({ background: wallpaperBackground(tk, image, big ? 288 : 144) })
    .children(
      h.div
        .class(bubble, "self-start rounded-ss-md")
        .style({ background: tk["surface-2"] ?? "var(--surface-2)", color: tk.ink ?? "var(--ink)" })
        .children(big ? t("previewAsk") : t("previewHi")),
      h.div
        .class(bubble, "self-end rounded-se-md")
        .style({ background: tk["bubble-me-bg"], color: tk["bubble-me-ink"] })
        .children(big ? t("previewAnswer") : t("previewHello")),
    )
}

const label = "text-sm font-semibold"
const swatch =
  "h-9 w-9 cursor-pointer rounded-full border border-[var(--rule-strong)] bg-transparent p-0.5 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"

/** Edits a theme: any change makes it "Custom". */
const custom = (t: NawahTheme, patch: Partial<NawahTheme>): NawahTheme => customTheme(t, { ...t, ...patch })
const without = <A>(xs: ReadonlyArray<A>, i: number) => xs.filter((_, j) => j !== i)
const swap = <A>(xs: ReadonlyArray<A>, i: number, x: A) => xs.map((y, j) => (j === i ? x : y))

const COLOR_WORDS = {
  bubble: { nth: "bubbleColor", remove: "removeBubbleColor", add: "addBubbleColor" },
  wallpaper: { nth: "wallpaperColor", remove: "removeWallpaperColor", add: "addWallpaperColor" },
} as const

/** 1–4 color inputs with Add (from the last color, or `first`) and Remove; removing the last one hands back `[]`. */
const Colors = (
  h: H,
  name: keyof typeof COLOR_WORDS,
  colors: ReadonlyArray<string>,
  first: string,
  set: (colors: ReadonlyArray<string>) => Message,
) =>
  h.div.class("flex flex-wrap items-center gap-2").children(
    colors.map((c, i) =>
      h.span
        .key(`${name}${i}`)
        .class("inline-flex items-center gap-0.5 rounded-md bg-[var(--surface-2)] p-1 pe-1.5")
        .children(
          h.input
            .attrs({ type: "color", "aria-label": t(COLOR_WORDS[name].nth, { n: i + 1 }) })
            .class(swatch)
            .value(c)
            .on("input", ({ value }) => set(swap(colors, i, value.toLowerCase()))),
          h.button
            .attrs({ type: "button", "aria-label": t(COLOR_WORDS[name].remove, { n: i + 1 }) })
            .class("rounded-sm p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]")
            .on("click", set(without(colors, i)))
            .children(Icon(h, "close", 13)),
        ),
    ),
    colors.length < 4
      ? Button(h, "ghost")
          .class("h-9 px-3 text-sm")
          .attr("aria-label", t(COLOR_WORDS[name].add))
          .on("click", set([...colors, colors.at(-1) ?? first]))
          .children(Icon(h, "plus", 15), colors.length === 0 ? t("common.add") : t("addColor"))
      : null,
  )

const card = "rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs"
const heading = "px-1 pb-2 text-[13px] font-medium text-[var(--muted)]"
const hint = "px-1 pt-2 text-xs leading-relaxed text-[var(--muted)]"
/** One line of the Custom card: a label (and a small note) beside its controls; stacks on phones. */
const Line = (h: H, name: string, note: string | null, ...controls: ReadonlyArray<View.Input<Message>>) =>
  h.div
    .class("flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--rule)] px-3.5 py-3 last:border-b-0")
    .children(
      h.p
        .class("min-w-32 flex-1", label)
        .children(name, note ? h.span.class("block text-xs font-normal text-[var(--muted)]").children(note) : null),
      ...controls,
    )

export const ThemeSection = (h: H, model: Model) => {
  const theme = model.ui.chatTheme
  const scheme = schemeOf(model)
  const current = encodeTheme(theme)
  return h.div.class("flex flex-col gap-6").children(
    // Telegram's big live chat on top: every change below shows here first.
    h.div.class(card, "p-1.5").children(ThemePreview(h, theme, scheme, true, model.ui.wallpaperImage)),
    h.section.attr("aria-label", t("themes")).children(
      h.h3.class(heading).children(t("themes")),
      h.div
        // A wrapping grid, so the last theme is never cut off (either direction).
        .class("grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2 pt-1 pb-2")
        .attrs({ role: "radiogroup", "aria-label": t("chatTheme") })
        .children(
          PRESETS.map((p) => {
            const on = encodeTheme(p) === current
            return h.button
              .key(p.name)
              .attrs({
                type: "button",
                role: "radio",
                "aria-checked": on ? "true" : "false",
                "aria-label": themeName(p.name),
              })
              .class(
                "flex min-w-0 flex-col gap-1.5 rounded-lg p-1 text-start transition-colors",
                on ? "outline-2 -outline-offset-2 outline-[var(--accent)]" : "hover:bg-[var(--hover)]",
              )
              .on("click", Message.ChangedChatTheme({ theme: p }))
              .children(
                ThemePreview(h, p, scheme),
                h.span
                  .class(
                    "flex items-center justify-center gap-1 px-1 text-xs",
                    on && "font-semibold text-[var(--accent)]",
                  )
                  .children(on ? Icon(h, "check", 12) : null, themeName(p.name)),
              )
          }),
        ),
    ),
    h.section.attr("aria-label", t("lightOrDark")).children(
      h.h3.class(heading).children(t("lightOrDark")),
      // shadcn Tabs: a muted track, the chosen one raised on the page color.
      h.div
        .class("inline-flex w-full rounded-lg bg-[var(--surface-2)] p-[3px] sm:w-auto")
        .attrs({ role: "radiogroup", "aria-label": t("lightOrDark") })
        .children(
          (
            [
              ["light", "me.light", "sun"],
              ["dark", "me.dark", "moon"],
              ["system", "me.system", "laptop"],
            ] as const
          ).map(([m, name, icon]) =>
            h.button
              .attrs({ type: "button", role: "radio", "aria-checked": model.ui.theme === m ? "true" : "false" })
              .class(
                "inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-4 text-sm font-medium transition-colors sm:flex-none",
                model.ui.theme === m
                  ? "bg-[var(--bg)] text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--ink)]",
              )
              .on("click", Message.ChangedTheme({ theme: m as Theme }))
              .children(Icon(h, icon, 15), t(name)),
          ),
        ),
      h.p.class(hint).children(t("lightDarkHint")),
    ),
    WallpaperSection(h, model, scheme),
    h.section.attr("aria-label", t("customTheme")).children(
      h.h3.class(heading).children(t("mySettings.custom")),
      h.div.class(card).children(
        Line(
          h,
          t("mySettings.accent"),
          null,
          h.input
            .attrs({ type: "color", "aria-label": t("accentColor") })
            .class(swatch)
            .value(theme.accent)
            .on("input", ({ value }) =>
              Message.ChangedChatTheme({ theme: custom(theme, { accent: value.toLowerCase() }) }),
            ),
        ),
        Line(
          h,
          t("myBubbles"),
          theme.bubble || theme.light?.bubble || theme.dark?.bubble ? null : t("sameAsAccent"),
          Colors(h, "bubble", theme.bubble ?? [], theme.accent, (colors) => {
            const { bubble: _, ...rest } = theme
            return Message.ChangedChatTheme({
              theme: customTheme(theme, colors.length ? { ...rest, bubble: colors } : rest),
            })
          }),
        ),
      ),
    ),
    h.section.attr("aria-label", t("shareTheme")).children(
      h.h3.class(heading).children(t("shareTheme")),
      h.div.class(card, "flex flex-col gap-3 p-3.5").children(
        h.div.class("flex flex-wrap gap-2").children(
          Button(h, "secondary")
            .on("click", Message.ClickedCopy({ text: current }))
            .children(Icon(h, "copy", 15), t("mySettings.copyTheme")),
          Button(h, "secondary")
            .attr("aria-expanded", model.ui.themePaste === null ? "false" : "true")
            .on("click", Message.ToggledThemePaste())
            .children(Icon(h, "file", 15), t("mySettings.pasteTheme")),
        ),
        model.ui.themePaste === null
          ? null
          : h.form
              .attr("aria-label", t("mySettings.pasteTheme"))
              .class("flex flex-col gap-2")
              .on("submit", Message.SubmittedThemePaste(), { preventDefault: true })
              .children(
                h.textarea
                  .attrs({
                    "aria-label": t("themeJson"),
                    rows: "6",
                    spellcheck: "false",
                    placeholder: '{ "v": 1, … }',
                    dir: "ltr",
                  })
                  .class(
                    "w-full rounded-md border border-[var(--rule)] bg-transparent p-3 font-mono text-xs shadow-xs outline-none focus:border-[var(--accent)]",
                  )
                  .value(model.ui.themePaste)
                  .on("input", ({ value }) => Message.ChangedThemePaste({ value })),
                model.ui.themeError
                  ? h.p
                      .attr("role", "alert")
                      .class("rounded-md bg-[var(--warn-soft)] px-3 py-2 text-sm")
                      .children(model.ui.themeError)
                  : null,
                Button(h, "primary")
                  .class("self-start")
                  .attr("type", "submit")
                  .disabled(model.ui.themePaste.trim() === "")
                  .children(t("applyTheme")),
              ),
      ),
      h.p.class(hint).children(t("shareThemeHint")),
    ),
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
  [
    "relative aspect-[3/4] overflow-hidden rounded-lg border border-[var(--rule)] transition-shadow",
    on
      ? "outline-2 outline-offset-2 outline-[var(--accent)]"
      : "hover:shadow-md focus-visible:outline-2 focus-visible:outline-[var(--accent)]",
  ].join(" ")

const Check = (h: H) =>
  h.span
    .class(
      "absolute end-1.5 bottom-1.5 grid h-5 w-5 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)]",
    )
    .children(Icon(h, "check", 12))

/** The theme with another wallpaper (or none); it becomes "Custom". */
const withWallpaper = (theme: NawahTheme, w: Wallpaper | null): NawahTheme => {
  const { wallpaper: _, ...rest } = theme
  return custom(rest, w ? { wallpaper: w } : {})
}

const WallpaperSection = (h: H, model: Model, scheme: Scheme) => {
  const theme = model.ui.chatTheme
  const wall = theme.wallpaper
  const image = model.ui.wallpaperImage
  const same = (w: Wallpaper | undefined) => JSON.stringify(w ?? null) === JSON.stringify(wall ?? null)
  const tile = (w: Wallpaper | null, name: string) => {
    const on = image === null && same(w ?? undefined)
    return h.button
      .key(name)
      .attrs({ type: "button", role: "radio", "aria-checked": on ? "true" : "false", "aria-label": name })
      .class(tileClass(on))
      .style({
        background: w ? wallpaperBackground(themeTokens({ ...theme, wallpaper: w }, scheme), null, 120) : "var(--bg)",
      })
      .on("click", Message.PickedWallpaper({ wallpaper: w }))
      .children(
        w
          ? null
          : h.span.class("absolute inset-0 grid place-items-center text-xs text-[var(--muted)]").children(t("none")),
        on ? Check(h) : null,
      )
  }
  const setPattern = (p: PatternId | null) => {
    const base = wall ?? { colors: [themeTokens(theme, "light")["accent-soft"]], rotation: 0 as const }
    const { pattern: _, intensity, ...fill } = base
    return Message.ChangedChatTheme({
      theme: withWallpaper(theme, p ? { ...fill, pattern: p, intensity: intensity ?? DEFAULT_INTENSITY } : fill),
    })
  }
  const chip = (p: PatternId | null) => {
    const on = (wall?.pattern ?? null) === p
    const tk = themeTokens(
      { ...theme, wallpaper: { ...(wall ?? { colors: ["#eeeeee"], rotation: 0 }), ...(p ? { pattern: p } : {}) } },
      scheme,
    )
    return h.button
      .key(p ?? "none")
      .attrs({ type: "button", role: "radio", "aria-checked": on ? "true" : "false" })
      .class(
        "inline-flex h-9 items-center gap-2 rounded-md border ps-1 pe-3 text-sm transition-colors",
        on
          ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--ink)]"
          : "border-[var(--rule)] hover:bg-[var(--hover)]",
      )
      .on("click", setPattern(p))
      .children(
        h.span
          .attr("aria-hidden", "true")
          .class("h-7 w-7 rounded-full border border-[var(--rule)]")
          .style({ background: p ? wallpaperBackground(tk, null, 56) : "var(--bg)" }),
        p ? t(PATTERN_WORDS[p]) : t("none"),
      )
  }
  return h.section.attr("aria-label", t("wallpaper")).children(
    h.h3.class(heading).children(t("wallpaper")),
    h.div.class(card).children(
      h.div
        .class("grid grid-cols-4 gap-2.5 border-b border-[var(--rule)] p-3.5 sm:grid-cols-7")
        .attrs({ role: "radiogroup", "aria-label": t("wallpaper") })
        .children(
          tile(null, t("none")),
          WALLPAPERS.map((w) => tile(w.wallpaper, t("wallpaperNamed", { name: themeName(w.name) }))),
          image
            ? h.div
                .key("photo")
                .attrs({ role: "radio", "aria-checked": "true", "aria-label": t("myPhoto"), tabindex: "0" })
                .class(tileClass(true))
                .style({ background: `url("${image}") center / cover no-repeat` })
                .children(Check(h))
            : null,
          // A label around a hidden file input: the tile itself opens the picker.
          h.label
            .key("upload")
            .class(
              tileClass(false),
              "flex cursor-pointer flex-col items-center justify-center gap-1 border-dashed p-1 text-center text-[11px] leading-tight text-[var(--muted)] hover:text-[var(--ink)] focus-within:outline-2 focus-within:outline-[var(--accent)]",
            )
            .children(
              Icon(h, "image", 18),
              t("uploadPhoto"),
              h.input
                .attrs({ type: "file", accept: "image/*", "aria-label": t("uploadPhoto") })
                .class("sr-only")
                .value("")
                .on("change", ({ files }) => Message.PickedWallpaperImage({ files })),
            ),
        ),
      model.ui.wallpaperError
        ? h.p
            .attr("role", "alert")
            .class("mx-3.5 mt-3 rounded-md bg-[var(--warn-soft)] px-3 py-2 text-sm")
            .children(model.ui.wallpaperError)
        : null,
      image
        ? Line(
            h,
            t("myPhoto"),
            t("wallpaperPhotoHint"),
            Button(h, "ghost")
              .class("h-9 px-3 text-sm")
              .on("click", Message.RemovedWallpaperImage())
              .children(Icon(h, "trash", 15), t("removeWallpaperPhoto")),
          )
        : [
            Line(
              h,
              t("pattern"),
              null,
              h.div
                .class("flex flex-wrap gap-1.5")
                .attrs({ role: "radiogroup", "aria-label": t("pattern") })
                .children(chip(null), PATTERN_IDS.map(chip)),
            ),
            wall?.pattern
              ? Line(
                  h,
                  t("patternStrength"),
                  null,
                  h.input
                    .attrs({
                      type: "range",
                      min: "0",
                      max: "100",
                      step: "5",
                      "aria-label": t("patternStrength"),
                    })
                    .class("w-full max-w-64 accent-[var(--accent)] sm:w-64")
                    .value(String(wall.intensity ?? DEFAULT_INTENSITY))
                    .on("input", ({ value }) =>
                      Message.ChangedChatTheme({
                        theme: withWallpaper(theme, { ...wall, intensity: Math.round(Number(value)) }),
                      }),
                    ),
                )
              : null,
            Line(
              h,
              t("wallpaperColors"),
              wall ? null : t("none"),
              h.div.class("flex flex-wrap items-center gap-2").children(
                Colors(h, "wallpaper", wall?.colors ?? [], themeTokens(theme, "light")["accent-soft"], (colors) =>
                  Message.ChangedChatTheme({
                    theme: withWallpaper(theme, colors.length ? { ...(wall ?? { rotation: 0 }), colors } : null),
                  }),
                ),
                wall && wall.colors.length === 2
                  ? Button(h, "ghost")
                      .class("h-9 px-3 text-sm")
                      .attr("aria-label", t("rotateWallpaper", { deg: wall.rotation }))
                      .on(
                        "click",
                        Message.ChangedChatTheme({
                          theme: withWallpaper(theme, { ...wall, rotation: ((wall.rotation + 45) % 360) as Rotation }),
                        }),
                      )
                      .children(Icon(h, "expand", 15), `${wall.rotation}°`)
                  : null,
              ),
            ),
          ],
    ),
    h.p.class(hint).children(t("wallpaperPhotoHint")),
  )
}

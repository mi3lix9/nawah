// Settings › Chat › Theme. Borrowed from Telegram's chat theme picker: every choice is a small chat
// (wallpaper, one incoming bubble, one of mine) drawn with that theme's own tokens, so you pick by look.
import { themeName } from "@nawah/client"
import { Button, Icon } from "@nawah/ui"
import { encodeTheme, type NawahTheme, PRESETS, type Scheme, themeTokens } from "@nawah/ui/theme"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model, Theme } from "../../app/model.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>
type Rotation = NonNullable<NawahTheme["wallpaper"]>["rotation"]

export const schemeOf = (model: Model): Scheme =>
  model.ui.theme === "system" ? (model.dark ? "dark" : "light") : model.ui.theme

/** A small chat in `theme`: its wallpaper (or the plain background), a bubble from someone, one of mine. */
export const ThemePreview = (h: H, theme: NawahTheme, scheme: Scheme, big = false) => {
  const tk = themeTokens(theme, scheme)
  const bubble = "max-w-[75%] rounded-2xl px-2.5 py-1 leading-snug"
  return h.div
    .attr("aria-hidden", "true")
    .class(
      "flex flex-col justify-end gap-1.5 overflow-hidden rounded-xl border border-[var(--rule)] p-2.5",
      big ? "h-44 text-sm" : "h-24 text-[11px]",
    )
    .style({ background: tk.wallpaper === "none" ? "var(--bg)" : tk.wallpaper })
    .children(
      h.div
        .class(bubble, "self-start rounded-ss-md bg-[var(--surface-2)] text-[var(--ink)]")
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
const custom = (t: NawahTheme, patch: Partial<NawahTheme>): NawahTheme => ({ ...t, ...patch, name: "Custom" })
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
        .class("inline-flex items-center gap-0.5 rounded-full bg-[var(--surface-2)] p-1 pe-1.5")
        .children(
          h.input
            .attrs({ type: "color", "aria-label": t(COLOR_WORDS[name].nth, { n: i + 1 }) })
            .class(swatch)
            .value(c)
            .on("input", ({ value }) => set(swap(colors, i, value.toLowerCase()))),
          h.button
            .attrs({ type: "button", "aria-label": t(COLOR_WORDS[name].remove, { n: i + 1 }) })
            .class("rounded-full p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]")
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

export const ThemeSection = (h: H, model: Model) => {
  const theme = model.ui.chatTheme
  const scheme = schemeOf(model)
  const current = encodeTheme(theme)
  const wall = theme.wallpaper
  return h.div.class("flex flex-col gap-5").children(
    h.div
      .class("flex gap-2")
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
              "flex flex-1 items-center justify-center gap-2 rounded-xl border py-2.5 text-sm",
              model.ui.theme === m
                ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
                : "border-[var(--rule)] hover:bg-[var(--hover)]",
            )
            .on("click", Message.ChangedTheme({ theme: m as Theme }))
            .children(Icon(h, icon, 16), t(name)),
        ),
      ),
    h.div
      .class("grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4")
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
              "flex flex-col gap-1.5 rounded-2xl p-1.5 text-start outline-offset-2",
              on ? "outline-2 outline-[var(--accent)]" : "hover:bg-[var(--hover)]",
            )
            .on("click", Message.ChangedChatTheme({ theme: p }))
            .children(
              ThemePreview(h, p, scheme),
              h.span
                .class("flex items-center gap-1 px-1 text-sm", on && "font-semibold text-[var(--accent)]")
                .children(on ? Icon(h, "check", 14) : null, themeName(p.name)),
            )
        }),
      ),
    h.section
      .attr("aria-label", t("customTheme"))
      .class("flex flex-col gap-4 rounded-2xl border border-[var(--rule)] p-4")
      .children(
        h.h3.class("text-[15px] font-semibold").children(t("mySettings.custom")),
        ThemePreview(h, theme, scheme, true),
        h.label.class("flex items-center gap-3").children(
          h.input
            .attrs({ type: "color", "aria-label": t("accentColor") })
            .class(swatch)
            .value(theme.accent)
            .on("input", ({ value }) =>
              Message.ChangedChatTheme({ theme: custom(theme, { accent: value.toLowerCase() }) }),
            ),
          h.span.class(label).children(t("mySettings.accent")),
        ),
        h.div.class("flex flex-col gap-2").children(
          h.p
            .class(label)
            .children(
              t("myBubbles"),
              theme.bubble ? null : h.span.class("ms-2 font-normal text-[var(--muted)]").children(t("sameAsAccent")),
            ),
          Colors(h, "bubble", theme.bubble ?? [], theme.accent, (colors) => {
            const { bubble: _, ...rest } = theme
            return Message.ChangedChatTheme({
              theme: custom(rest, colors.length ? { bubble: colors } : {}),
            })
          }),
        ),
        h.div.class("flex flex-col gap-2").children(
          h.p
            .class(label)
            .children(
              t("wallpaper"),
              wall ? null : h.span.class("ms-2 font-normal text-[var(--muted)]").children(t("none")),
            ),
          h.div.class("flex flex-wrap items-center gap-2").children(
            Colors(h, "wallpaper", wall?.colors ?? [], themeTokens(theme, "light")["accent-soft"], (colors) => {
              const { wallpaper: _, ...rest } = theme
              return Message.ChangedChatTheme({
                theme: custom(rest, colors.length ? { wallpaper: { colors, rotation: wall?.rotation ?? 0 } } : {}),
              })
            }),
            wall && wall.colors.length === 2
              ? Button(h, "ghost")
                  .class("h-9 px-3 text-sm")
                  .attr("aria-label", t("rotateWallpaper", { deg: wall.rotation }))
                  .on(
                    "click",
                    Message.ChangedChatTheme({
                      theme: custom(theme, {
                        wallpaper: { ...wall, rotation: ((wall.rotation + 45) % 360) as Rotation },
                      }),
                    }),
                  )
                  .children(Icon(h, "expand", 15), `${wall.rotation}°`)
              : null,
          ),
        ),
        h.div.class("flex flex-wrap gap-2 border-t border-[var(--rule)] pt-4").children(
          Button(h, "secondary")
            .on("click", Message.ClickedCopy({ text: current }))
            .children(Icon(h, "copy", 15), t("mySettings.copyTheme")),
          Button(h, "ghost")
            .attr("aria-expanded", model.ui.themePaste === null ? "false" : "true")
            .on("click", Message.ToggledThemePaste())
            .children(t("mySettings.pasteTheme")),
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
                    "w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] p-3 font-mono text-xs outline-none focus:border-[var(--accent)]",
                  )
                  .value(model.ui.themePaste)
                  .on("input", ({ value }) => Message.ChangedThemePaste({ value })),
                model.ui.themeError
                  ? h.p
                      .attr("role", "alert")
                      .class("rounded-xl bg-[var(--warn-soft)] p-3 text-sm")
                      .children(model.ui.themeError)
                  : null,
                Button(h, "primary")
                  .class("self-start")
                  .attr("type", "submit")
                  .disabled(model.ui.themePaste.trim() === "")
                  .children(t("applyTheme")),
              ),
      ),
  )
}

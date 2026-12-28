// Settings › Theme: a live chat on top, light or dark, the ready themes, then my own colors and wallpaper. Every press changes
// the app at once and stays on this device. Whatever the colors, @nawah/ui/theme keeps every word readable.
import { themeName } from "@nawah/client"
import {
  DEFAULT_INTENSITY,
  encodeTheme,
  type NawahTheme,
  parseTheme,
  PATTERN_IDS,
  type PatternId,
  PRESETS,
  type Scheme,
  SERVER_THEME,
  themeTokens,
  type Wallpaper,
  WALLPAPERS,
  wallpaperBackground,
} from "@nawah/ui/theme"
import { Option } from "effect"
import { One } from "one"
import { type ReactNode, useRef, useState } from "react"
import { useUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import {
  Button,
  cn,
  Field,
  Icon,
  IconButton,
  press,
  Row,
  RowGroup,
  Section,
  Sheet,
  useRadios,
  useToast,
} from "../../../ui/index.ts"
import { pickWallpaper } from "../photo.ts"
import { ChipChoice, Lead, Note, Page } from "../pieces.tsx"
import { ColorInput } from "./ColorInput"
import {
  canUndo,
  pickTheme,
  setAccent,
  setBubble,
  setPhoto,
  setWallpaper,
  takeFrom,
  undoEdits,
  withWallpaper,
} from "./edit.ts"
import { ModeChoice, ThemeGrid, Tile, useScheme } from "./parts.tsx"
import { RangeInput } from "./RangeInput"
import { RADIOS } from "../../../ui/radio.ts"

/** A chat as it looks now. */
const Live = () => {
  const theme = useUi((u) => u.chatTheme)
  const image = useUi((u) => u.wallpaperImage)
  const tk = themeTokens(theme, useScheme())
  const bubble = "max-w-[78%] rounded-bubble px-3 py-2 text-sub leading-snug wrap-anywhere"
  return (
    // A phone on its side has no room to keep it in view.
    <div className="sticky top-0 z-10 [@media(max-height:480px)]:static">
      <div
        role="img"
        aria-label={t("set.live")}
        className="flex min-h-37 flex-col justify-end gap-1 overflow-hidden rounded-card border border-rule p-3"
        style={{ background: wallpaperBackground(tk, image, 216) }}
      >
        <span className={cn(bubble, "self-start rounded-es-tight bg-bubble text-ink")}>{t("previewAsk")}</span>
        <span
          className={cn(bubble, "self-end rounded-ee-tight")}
          style={{ background: tk["bubble-me-bg"], color: tk["bubble-me-ink"] }}
        >
          {t("previewAnswer")}
        </span>
      </div>
    </div>
  )
}

interface Swatch {
  readonly name: string
  readonly value: string
  readonly paint: string
  readonly ink: string
}

/** Round colors to pick one of, and a plus for any other. */
const Swatches = ({
  label,
  value,
  list,
  onPick,
  onMore,
}: {
  label: string
  value: string
  list: ReadonlyArray<Swatch>
  onPick: (index: number) => void
  onMore: (pressed: unknown) => void
}) => {
  const more = useRef<HTMLButtonElement>(null)
  const radio = useRadios(
    list.map((s) => s.value),
    value,
    (v) => onPick(list.findIndex((s) => s.value === v)),
  )
  const ring = "flex h-hit w-hit items-center justify-center rounded-pill border-2 p-0.5"
  const face = "flex h-full w-full items-center justify-center rounded-pill border border-rule"
  return (
    <div className="flex flex-col gap-1 p-3">
      <h3 className="m-0 text-sub font-semibold">{label}</h3>
      <div className="flex flex-wrap gap-1">
        <div role={RADIOS} aria-label={label} className="contents">
          {list.map((s, i) => (
            <button
              key={s.value}
              {...radio(i)}
              aria-label={s.name}
              className={cn(ring, s.value === value ? "border-ink" : "border-transparent", press)}
            >
              <span className={face} style={{ background: s.paint, color: s.ink }}>
                {s.value === value ? <Icon name="check" size={18} /> : null}
              </span>
            </button>
          ))}
        </div>
        <button
          ref={more}
          type="button"
          aria-label={`${label}: ${t("set.otherColor")}`}
          className={cn(ring, "border-transparent", press)}
          onClick={() => onMore(more.current)}
        >
          <span className={cn(face, "text-ink")}>
            <Icon name="plus" size={18} />
          </span>
        </button>
      </div>
    </div>
  )
}

type Which = "accent" | "bubble" | "wallpaper"
const byName = (names: ReadonlyArray<string>) => names.map((n) => PRESETS.find((p) => p.name === n)!)
const ACCENTS = byName(["Classic", "Violet", "Green", "Cyan", "Orange", "Rose", "Slate", "Teal", "Mono"])
const BUBBLES = byName(["Classic", "Blue", "Violet", "Green", "Rose", "Slate", "Sunset", "Ocean", "Aurora", "Peach"])
const bubbleOf = (theme: NawahTheme, scheme: Scheme) => theme[scheme]?.bubble ?? theme.bubble ?? [theme.accent]

const MakeItYours = () => {
  const theme = useUi((u) => u.chatTheme)
  const scheme = useScheme()
  const now = themeTokens(theme, scheme)
  const [open, setOpen] = useState<Which | null>(null)
  const last = useRef<{ which: Which; pressed: unknown }>({ which: "accent", pressed: null })
  const more = (which: Which) => (pressed: unknown) => {
    last.current = { which, pressed }
    setOpen(which)
  }
  return (
    <Section title={t("set.makeYours")}>
      <RowGroup>
        <Swatches
          label={t("set.buttons")}
          value={now.accent}
          list={ACCENTS.map((p) => {
            const tk = themeTokens(p, scheme)
            return { name: themeName(p.name), value: tk.accent, paint: tk.accent, ink: tk["accent-ink"] }
          })}
          onPick={(i) => takeFrom(ACCENTS[i]!, "accent")}
          onMore={more("accent")}
        />
        <Swatches
          label={t("myBubbles")}
          value={now["bubble-me-bg"]}
          list={BUBBLES.map((p) => {
            const tk = themeTokens(p, scheme)
            const paint = tk["bubble-me-bg"]
            return { name: themeName(p.name), value: paint, paint, ink: tk["bubble-me-ink"] }
          })}
          onPick={(i) => takeFrom(BUBBLES[i]!, "bubble")}
          onMore={more("bubble")}
        />
      </RowGroup>
      <ColorSheet
        which={open ?? last.current.which}
        open={open !== null}
        pressed={last.current.pressed}
        onClose={() => setOpen(null)}
      />
    </Section>
  )
}

/** Any color: one for buttons, up to four for bubbles and the wallpaper. Each change shows behind it at once. */
const ColorSheet = ({
  which,
  open,
  pressed,
  onClose,
}: {
  which: Which
  open: boolean
  pressed?: unknown
  onClose: () => void
}) => {
  const theme = useUi((u) => u.chatTheme)
  const scheme = useScheme()
  const wall = theme.wallpaper
  const soft = themeTokens(theme, "light")["accent-soft"]
  const one = which === "accent"
  const colors = one
    ? [theme[scheme]?.accent ?? theme.accent]
    : which === "bubble"
      ? bubbleOf(theme, scheme)
      : (wall?.colors ?? [soft])
  const set = (next: ReadonlyArray<string>) =>
    which === "accent"
      ? setAccent(next[0]!)
      : which === "bubble"
        ? setBubble(next)
        : setWallpaper({ ...(wall ?? { rotation: 0 }), colors: next })
  const title = t(one ? "set.colorButtons" : which === "bubble" ? "set.colorBubbles" : "set.wallColors")
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={title}
      title={title}
      anchor={pressed}
      foot={
        <Button variant="main" wide onClick={onClose}>
          {t("set.done")}
        </Button>
      }
    >
      <div className="flex flex-col gap-2 px-2 pb-2">
        {one ? null : <Lead className="px-2">{t("set.colorsLead")}</Lead>}
        <RowGroup className="bg-field">
          {colors.map((c, i) => {
            const name = one ? t("set.color") : t("set.colorN", { n: i + 1 })
            return (
              <div key={i} className="flex min-h-13 items-center gap-3 px-3 py-1">
                <ColorInput label={name} value={c} onChange={(v) => set(colors.map((x, j) => (j === i ? v : x)))} />
                <span aria-hidden="true" className="min-w-0 flex-1 text-body">
                  {name}
                </span>
                {colors.length > 1 ? (
                  <IconButton
                    label={t("set.removeNamed", { name })}
                    icon="close"
                    onClick={() => set(colors.filter((_, j) => j !== i))}
                  />
                ) : null}
              </div>
            )
          })}
          {!one && colors.length < 4 ? (
            <Row icon="plus" tone="accent" label={t("addColor")} onClick={() => set([...colors, colors.at(-1)!])} />
          ) : null}
          {which === "bubble" && theme.bubble ? (
            <Row icon="copy" label={t("sameAsAccent")} flat onClick={() => setBubble([])} />
          ) : null}
          {which === "wallpaper" && wall && colors.length === 2 ? (
            <Row
              icon="arrowUpDown"
              label={t("set.direction")}
              value={`${wall.rotation}°`}
              flat
              onClick={() => setWallpaper({ ...wall, rotation: ((wall.rotation + 45) % 360) as Wallpaper["rotation"] })}
            />
          ) : null}
        </RowGroup>
        <p className="m-0 px-3 text-meta wrap-anywhere text-muted">{t("set.colorsHint")}</p>
      </div>
    </Sheet>
  )
}

const PATTERN_WORDS = {
  chat: "patternChat",
  tech: "patternTech",
  nature: "patternNature",
  shapes: "patternShapes",
  space: "patternSpace",
} as const

const NONE = "none"
const PHOTO = "photo"

const WallpaperPart = () => {
  const theme = useUi((u) => u.chatTheme)
  const image = useUi((u) => u.wallpaperImage)
  const scheme = useScheme()
  const wall = theme.wallpaper
  const [photo, setPhotoSheet] = useState(false)
  const [colors, setColors] = useState(false)
  const at = image
    ? PHOTO
    : !wall
      ? NONE
      : (WALLPAPERS.find((w) => JSON.stringify(w.wallpaper.colors) === JSON.stringify(wall.colors))?.name ?? null)
  const names = [NONE, PHOTO, ...WALLPAPERS.map((w) => w.name)]
  const radio = useRadios(names, at, (n) =>
    n === PHOTO
      ? setPhotoSheet(true)
      : setWallpaper(n === NONE ? null : WALLPAPERS.find((w) => w.name === n)!.wallpaper),
  )
  const setPattern = (p: PatternId | typeof NONE) => {
    if (!wall) return
    const { pattern: _, intensity, ...fill } = wall
    setWallpaper(p === NONE ? fill : { ...fill, pattern: p, intensity: intensity ?? DEFAULT_INTENSITY })
  }
  return (
    <Section title={t("wallpaper")}>
      <div
        role={RADIOS}
        aria-label={t("wallpaper")}
        className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2 px-1"
      >
        <Tile name={t("none")} on={at === NONE} radio={radio(0)} tall background="var(--bg)" />
        <Tile
          name={t("myPhoto")}
          on={at === PHOTO}
          radio={radio(1)}
          tall
          background={image ? `url("${image}") center / cover no-repeat` : "var(--bg)"}
        >
          {image ? null : (
            <span className="self-center text-ink-2">
              <Icon name="image" size={24} />
            </span>
          )}
        </Tile>
        {WALLPAPERS.map((w, i) => (
          <Tile
            key={w.name}
            name={themeName(w.name)}
            on={at === w.name}
            radio={radio(i + 2)}
            tall
            background={wallpaperBackground(themeTokens(withWallpaper(theme, w.wallpaper), scheme), null, 110)}
          />
        ))}
      </div>
      {image ? (
        <Section hint={t("set.photoStays")}>
          <RowGroup>
            <Row icon="image" label={t("set.photoOther")} onClick={() => setPhotoSheet(true)} />
            <Row icon="trash" tone="danger" label={t("removeWallpaperPhoto")} flat onClick={() => setPhoto(null)} />
          </RowGroup>
        </Section>
      ) : wall ? (
        <Section title={t("set.drawings")}>
          <ChipChoice<PatternId | typeof NONE>
            label={t("set.drawings")}
            value={wall.pattern ?? NONE}
            options={[[NONE, t("none")], ...PATTERN_IDS.map((p) => [p, t(PATTERN_WORDS[p])] as const)]}
            onPick={setPattern}
          />
          <RowGroup>
            {wall.pattern ? (
              <div className="flex flex-col gap-1 px-3 py-2">
                <span aria-hidden="true" className="text-body">
                  {t("set.strength")}
                </span>
                <RangeInput
                  label={t("set.strength")}
                  value={wall.intensity ?? DEFAULT_INTENSITY}
                  onChange={(intensity) => setWallpaper({ ...wall, intensity })}
                />
              </div>
            ) : null}
            <Row icon="edit" label={t("set.wallColors")} onClick={() => setColors(true)} />
          </RowGroup>
        </Section>
      ) : null}
      <ColorSheet which="wallpaper" open={colors} onClose={() => setColors(false)} />
      <PhotoSheet open={photo} onClose={() => setPhotoSheet(false)} />
    </Section>
  )
}

const PhotoSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [problem, setProblem] = useState<string | null>(null)
  const close = () => {
    setProblem(null)
    onClose()
  }
  const choose = async () => {
    setProblem(null)
    const r = await pickWallpaper().catch(() => ({ problem: "tooBig" as const }))
    if (!r) return
    if ("problem" in r) return setProblem(t(r.problem === "notImage" ? "wallpaperNotImage" : "wallpaperTooBig"))
    setPhoto(r.data)
    close()
  }
  return (
    <Sheet
      open={open}
      onCancel={close}
      label={t("set.photoTitle")}
      title={t("set.photoTitle")}
      className="md:max-w-110"
      foot={
        <Button variant="main" wide onClick={() => void choose()}>
          {t(problem ? "set.photoOther" : "set.photoChoose")}
        </Button>
      }
    >
      <div className="flex flex-col gap-2 px-2 pb-2">
        <Lead className="px-2">{t("set.photoLead")}</Lead>
        {problem ? (
          <div role="alert">
            <Note icon="image" title={t("set.photoFailed")} warn>
              {problem}
            </Note>
          </div>
        ) : null}
      </div>
    </Sheet>
  )
}

export const ShareThemeSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const theme = useUi((u) => u.chatTheme)
  const toast = useToast()
  const [paste, setPaste] = useState("")
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    setPaste("")
    setError(null)
    onClose()
  }
  const apply = () => {
    const parsed = parseTheme(paste)
    if (Option.isNone(parsed)) return setError(t("themeNotJson"))
    // A pasted theme is a choice, also one copied from a server's own.
    pickTheme(parsed.value.name === SERVER_THEME ? { ...parsed.value, name: "Custom" } : parsed.value)
    close()
  }
  return (
    <Sheet
      open={open}
      onCancel={close}
      label={t("set.shareTheme")}
      title={t("set.shareTheme")}
      className="md:max-w-110"
      foot={
        <Button variant="main" wide disabled={paste.trim() === ""} onClick={apply}>
          {t("set.useTheme")}
        </Button>
      }
    >
      <div className="flex flex-col gap-3 px-3 pb-2">
        <Lead className="px-1">{t("set.shareLead")}</Lead>
        <Button
          wide
          onClick={() =>
            void One.Clipboard.setString(encodeTheme(theme)).then((ok) =>
              toast(t(ok ? "set.themeCopied" : "copyFailed")),
            )
          }
        >
          {t("set.copyTheme")}
        </Button>
        <Field
          label={t("mySettings.pasteTheme")}
          rows={4}
          spellCheck={false}
          autoCapitalize="none"
          value={paste}
          onChange={(v) => {
            setPaste(v)
            setError(null)
          }}
          error={error}
        />
      </div>
    </Sheet>
  )
}

const Part = ({ children }: { children: ReactNode }) => <div className="px-3 py-1">{children}</div>

export const ThemePage = () => {
  const theme = useUi((u) => u.chatTheme)
  const image = useUi((u) => u.wallpaperImage)
  const [share, setShare] = useState(false)
  return (
    <Page title={t("set.theme")} root local>
      <Live />
      <Section hint={t("set.systemHint")}>
        <ModeChoice />
      </Section>
      <Section title={t("set.readyThemes")}>
        <ThemeGrid />
      </Section>
      {canUndo(theme, image) ? (
        <Part>
          <Button onClick={undoEdits}>{t("set.undoEdits")}</Button>
        </Part>
      ) : null}
      <MakeItYours />
      <WallpaperPart />
      <Section hint={t("set.themeMine")}>
        <RowGroup>
          <Row icon="copy" label={t("set.shareTheme")} onClick={() => setShare(true)} />
        </RowGroup>
      </Section>
      <ShareThemeSheet open={share} onClose={() => setShare(false)} />
    </Page>
  )
}

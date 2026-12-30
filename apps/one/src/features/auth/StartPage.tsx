// Every page before the first chat has this one shape: a full page with one pane, a card over the wallpaper from 600
// wide, and two columns on a phone on its side, so the button is never under the fold.
import type { InviteFace } from "@nawah/client"
import type { ServerInfo } from "@nawah/contracts"
import { colorFor, initials } from "@nawah/ui/names"
import { locale } from "@nawah/ui/i18n"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useLayout } from "../../app/layout.ts"
import { Wallpaper } from "../../app/Pane.tsx"
import { restart } from "../../app/restart" // no extension: the platform file wins
import { iso, t } from "../../i18n.ts"
import { writePref } from "../../session/storage.ts"
import { cn, Icon, IconButton, type IconName, KeepLive, own, ownErrors, Photo, usePageBack } from "../../ui/index.ts"
import { KeyboardRoom, useFieldInSight } from "../../ui/KeyboardRoom.tsx"

/** The server's name for a sentence: "Join Acme", or "Join this server" when it has none. */
export const serverName = (info: ServerInfo) => info.name ?? t("start.thisServer")

const Logo = ({ url, size, fallback }: { url: string; size: number; fallback: ReactNode }) => {
  const [broken, setBroken] = useState(false)
  return broken ? (
    fallback
  ) : (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-tight object-contain"
      style={{ width: size, height: size }}
      onError={() => setBroken(true)}
    />
  )
}

/** Whose server this is, at the top of a page: its owner's logo and name, or Nawah's. */
const Mark = ({ info }: { info: ServerInfo }) => {
  const nawah = <img src="/favicon.svg" alt="" width={28} height={28} className="h-7 w-7 shrink-0" />
  return (
    <span className="flex min-w-0 items-center gap-2 ps-2 font-semibold">
      {info.rules.logoUrl ? <Logo url={info.rules.logoUrl} size={28} fallback={nawah} /> : nawah}
      <span dir="auto" className="truncate text-name">
        {info.name ?? "Nawah"}
      </span>
    </span>
  )
}

/** Above a company's title: its logo, or its initials on the accent. */
export const ServerTile = ({ info }: { info: ServerInfo }) => {
  const name = info.name ?? "Nawah"
  const letters = (
    <span
      aria-hidden="true"
      className="flex h-18 w-18 shrink-0 items-center justify-center rounded-card bg-accent text-page font-semibold text-accent-ink"
    >
      {initials(name)}
    </span>
  )
  return info.rules.logoUrl ? <Logo url={info.rules.logoUrl} size={72} fallback={letters} /> : letters
}

/** The picture of a page that is only words. */
export const StartIcon = ({ name, warn = false }: { name: IconName; warn?: boolean }) => (
  <span
    aria-hidden="true"
    className={cn(
      "flex h-18 w-18 shrink-0 items-center justify-center rounded-pill",
      warn ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent-text",
    )}
  >
    <Icon name={name} size={32} />
  </span>
)

/** A press on words: "Already have an account? Sign in". */
export const TextButton = ({
  label,
  onClick,
  disabled,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
}) => (
  <button
    type="button"
    disabled={disabled === true}
    className="inline-flex min-h-hit items-center justify-center rounded-control px-2 text-sub font-semibold text-accent-text disabled:opacity-50"
    onClick={onClick}
  >
    {label}
  </button>
)
export const Line = ({ words, label, onClick }: { words?: string; label: string; onClick: () => void }) => (
  <div className="flex flex-wrap items-center justify-center text-center text-sub text-ink-2">
    {words ? <span>{words}</span> : null}
    <TextButton label={label} onClick={onClick} />
  </div>
)

/** Whom or what someone is on the way to, above the title of a form. */
export const Joining = ({ view, person }: { view: InviteFace; person: boolean }) => (
  <div className="flex min-w-0 items-center gap-2 text-sub font-medium">
    <Photo
      kind={person ? "person" : "group"}
      name={view.name}
      color={view.color ?? colorFor(view.name)}
      src={view.image}
      size={36}
    />
    <span className="min-w-0 wrap-anywhere">
      {t(person ? "start.chatWith" : "start.joining", { name: iso(view.name) })}
    </span>
  </div>
)

/** The language is read once, at the start: the other one starts the app again, as in Settings. */
const switchLanguage = () => {
  writePref("locale", locale() === "ar" ? "en" : "ar")
  restart()
}
const Language = () => (
  <button
    type="button"
    lang={locale() === "ar" ? "en" : "ar"}
    className="inline-flex min-h-hit shrink-0 items-center justify-center rounded-pill px-3 text-sub font-medium text-ink-2"
    onClick={switchLanguage}
  >
    {locale() === "ar" ? "English" : "العربية"}
  </button>
)

export interface StartPageProps {
  /** Drawn at the top of the page; null inside the app, where the pane says where I am. */
  readonly info: ServerInfo | null
  readonly onBack?: (() => void) | undefined
  readonly art?: ReactNode
  readonly title: string
  readonly sub?: ReactNode
  /** Under the title: the count of Members, what a Channel is about. */
  readonly under?: ReactNode
  readonly children?: ReactNode
  /** The buttons: the main one first. */
  readonly acts?: ReactNode
  /** Centred words with the buttons at the bottom, instead of a form from the top. Its title takes the focus. */
  readonly words?: boolean
  readonly form?: { readonly label: string; readonly onSubmit: () => void }
  /** Nothing is typed yet: changing the language starts the app again, and would lose it. */
  readonly language?: boolean
  readonly alert?: boolean
}

export const StartPage = (p: StartPageProps) => {
  const { size, width } = useLayout()
  const inside = p.info === null
  const wide = size === "short" && width >= 640
  const card = !inside && size !== "compact" && size !== "short"
  const together = inside && size !== "compact" && size !== "short"
  const title = useRef<HTMLHeadingElement>(null)
  // Inside the app the shell has the system's Back; before it, it would close the app and lose what was typed.
  usePageBack(inside ? undefined : p.onBack)
  // A page of words has no field to start in: a keyboard and a screen reader start at its title.
  useEffect(() => {
    if (p.words) title.current?.focus({ preventScroll: true })
  }, [p.words, p.title])
  const inner = (
    <>
      <header className="-mx-2 flex min-h-hit shrink-0 items-center gap-2">
        {p.onBack ? (
          <IconButton label={t("start.back")} icon="back" onClick={p.onBack} />
        ) : p.info ? (
          <Mark info={p.info} />
        ) : null}
        <span className="flex-1" />
        {p.language ? <Language /> : null}
      </header>
      <div
        className={cn(
          "flex",
          // Inside the app on a wide pane the words and their buttons stay together, in the middle.
          !together && "flex-auto",
          wide ? "flex-row items-center gap-8" : "flex-col gap-5",
          card || wide ? "pt-2" : "pt-4",
        )}
      >
        <div
          {...(p.alert ? { role: "alert" as const } : {})}
          className={cn(
            "flex flex-col gap-2",
            wide && "min-w-0 flex-1",
            p.words && !wide && !together && "flex-auto",
            p.words && "items-center justify-center text-center",
            p.words && card && "py-4",
          )}
        >
          {p.art ? <div className="mb-2 flex min-w-0">{p.art}</div> : null}
          <h1
            ref={title}
            {...(p.words ? { tabIndex: -1 } : {})}
            className={cn(
              "m-0 leading-tight font-bold text-balance wrap-anywhere text-ink outline-none",
              wide ? "text-title" : "text-page",
            )}
          >
            {own(p.title)}
          </h1>
          {p.sub ? <p className="m-0 text-body text-pretty wrap-anywhere text-ink-2">{p.sub}</p> : null}
          {p.under}
        </div>
        <div className={cn("flex flex-col", wide ? "min-w-0 flex-1 gap-2" : "gap-4")}>
          {p.children}
          <div className="flex flex-col gap-2">{p.acts}</div>
        </div>
      </div>
    </>
  )
  const box = cn(
    "relative flex w-full flex-col text-ink",
    card
      ? "glass w-110 rounded-sheet px-8 pt-4 pb-8"
      : cn("px-5", !together && "min-h-full flex-auto", inside && !wide && "m-auto max-w-110"),
    wide && "mx-auto max-w-210",
  )
  const insets = card
    ? {}
    : {
        paddingTop: inside ? 8 : START_TOP,
        // Clear of the system's bar, not on it.
        paddingBottom: inside ? 20 : "max(20px, calc(8px + env(safe-area-inset-bottom)))",
      }
  const body = p.form ? (
    <form
      {...ownErrors}
      aria-label={p.form.label}
      className={box}
      style={insets}
      onSubmit={(e) => {
        e.preventDefault()
        p.form?.onSubmit()
      }}
    >
      {inner}
    </form>
  ) : (
    <div className={box} style={insets}>
      {inner}
    </div>
  )
  return inside ? (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <KeepLive />
      {body}
    </div>
  ) : (
    <StartGround card={card} pane={!card}>
      {body}
    </StartGround>
  )
}

/** Over a page's first line: `StartGround` keeps the room for the clock, and at least this much is free. */
export const START_TOP = "max(0px, calc(8px - env(safe-area-inset-top)))"

/** The wallpaper of the app, with a page that scrolls over it. `pane`: the page covers it from edge to edge. */
export const StartGround = ({
  card,
  pane = false,
  children,
}: {
  card: boolean
  pane?: boolean
  children: ReactNode
}) => (
  <main className="relative flex h-full min-h-0 flex-1 flex-col" {...useFieldInSight()}>
    <Wallpaper />
    {/* Outside what scrolls: no line runs through the clock. */}
    <div
      aria-hidden="true"
      className={cn("relative shrink-0", pane && "bg-pane")}
      style={{ height: "env(safe-area-inset-top)" }}
    />
    <div
      // The page's color is on what scrolls: a scrollbar that takes room stands on it too.
      className={cn("relative flex min-h-0 flex-1 flex-col overflow-y-auto", pane && "bg-pane")}
      // On its side, a phone has the system's buttons or its camera there.
      style={{ paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}
    >
      <KeepLive />
      <div
        className={cn("flex min-h-full flex-auto shrink-0 flex-col", card && "items-center justify-center p-6")}
        // A page to the edges leaves the room for the system's lower bar itself.
        style={
          card
            ? {
                paddingBottom: "calc(24px + env(safe-area-inset-bottom))",
              }
            : {}
        }
      >
        {children}
      </div>
    </div>
    <KeyboardRoom />
  </main>
)
export { Language as LanguageButton, Mark as ServerMark }

// The floating top of a chat: Back (or the list's button), who it is, what can be done, and the pinned message under them,
// all on one piece of glass.
import type { ReactNode } from "react"
import { back } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { cn, IconButton, Parts } from "../../ui/index.ts"
import { pressRow, ringInside } from "../../ui/press.ts"
import { GlassFill } from "../../ui/GlassFill"
import { openFindIn } from "../shell/findState.ts"

const web = process.env.ONE_PLATFORM === "web"

export { RoomGlyph } from "../group/RoomIcon.tsx"

/** The glass itself, for what stands in the bar's place too (the selection). */
export const BarGlass = ({
  below,
  children,
  ...data
}: {
  below?: ReactNode
  children: ReactNode
  "data-select-bar"?: string
}) => (
  <header data-topbar="" data-glass="" className="glass relative mx-2 mt-2 overflow-hidden rounded-card" {...data}>
    <GlassFill radius={22} />
    <div className="relative flex min-h-bar items-center px-1">{children}</div>
    {below}
  </header>
)

export const TopBar = ({
  back,
  title,
  actions,
  pin,
  end,
  search,
  actionsDesktopOnly,
}: {
  back: ReactNode
  title: ReactNode
  actions: ReactNode | null
  /** The pinned message's line (PinLine): it draws nothing when nothing is pinned. */
  pin?: ReactNode
  /** After the actions (a Bot chat's Threads, with one pane). */
  end?: ReactNode
  /** Search in this conversation. */
  search?: { readonly conversationId: string; readonly label: string }
  /** The actions have nothing with one pane. */
  actionsDesktopOnly?: boolean
}) => {
  return (
    <BarGlass below={pin}>
      {back}
      <div className="flex min-w-0 flex-1 items-center gap-2">{title}</div>
      {search ? <SearchHere {...search} /> : null}
      {actions === null ? null : (
        <div className={cn("flex shrink-0 items-center", actionsDesktopOnly && "max-md:hidden")}>{actions}</div>
      )}
      {end}
    </BarGlass>
  )
}

/** Finds something in this chat, on the search's page. */
export const SearchHere = ({ conversationId, label }: { conversationId: string; label: string }) => (
  <IconButton label={label} icon="search" className="text-ink" onClick={() => openFindIn(conversationId)} />
)

/** The first thing in a page's top bar: Back with one pane, else the chat list's button. */
export const BackPill = () => {
  const { single, listShown, toggleList } = useShell()
  return (
    <IconButton
      label={single ? t("common.back") : t(listShown ? "hideList" : "showList")}
      icon={single ? "back" : "sidebar"}
      {...(single ? {} : { "aria-expanded": listShown })}
      className="text-ink"
      onClick={single ? back : toggleList}
    />
  )
}

/**
 * Who the chat is with, the same in every bar: photo, name, one line under it. All of it is one button: it opens the
 * profile, or the settings of a Group, Room or Bot. The heading of the page is around the button, not in it: what is in a
 * button is only its name to a screen reader.
 */
export const ChatTitle = (o: {
  avatar: ReactNode
  name: string
  /** After the name: a Bot's tag, a "› Thread" crumb. */
  after?: ReactNode
  sub: ReactNode
  /** The line under the name says what happens now, and is read out as it changes. */
  live?: boolean
  label: string
  onClick: () => void
  disabled?: boolean
  className?: string
}) => (
  <>
    <h1 aria-label={o.name} className="m-0 flex min-w-0 flex-1 text-body font-normal">
      <button
        type="button"
        data-chat-title=""
        disabled={o.disabled}
        className={cn(
          "flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-control px-1 text-start text-ink",
          pressRow,
          ringInside,
          o.className,
        )}
        onClick={o.onClick}
      >
        <span aria-hidden="true" className="flex shrink-0">
          {o.avatar}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span dir="auto" className="truncate text-head leading-tight font-semibold">
              {o.name}
            </span>
            {o.after}
          </span>
          {!web && !o.live && typeof o.sub === "string" && o.sub !== "" ? (
            <Parts text={o.sub} dir="auto" className="text-headsub leading-tight font-normal text-ink-2" />
          ) : o.sub ? (
            <span
              // Who is typing is a sentence of mine that starts with a name: the name mustn't turn it around. It is said
              // by the line outside the button.
              {...(o.live ? { "aria-hidden": true as const } : { dir: "auto" as const })}
              className="block truncate text-headsub leading-tight font-normal text-ink-2"
            >
              {o.sub}
            </span>
          ) : null}
        </span>
        <span className="sr-only">, {o.label}</span>
      </button>
    </h1>
    <span role="status" className="sr-only">
      {o.live ? o.sub : null}
    </span>
  </>
)

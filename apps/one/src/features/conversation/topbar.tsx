// Port of apps/web/src/features/conversation/topbar.ts: the top bar's capsules, the chat title, the thread crumb.
// One on every platform.
import type { ReactNode } from "react"
import { back } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { cn, Icon } from "../../ui/index.ts"
import { GlassFill } from "../../ui/GlassFill"
import { ChatMoreButton } from "../settings/AccountSheet.tsx"

export { RoomGlyph } from "../group/RoomIcon.tsx"

const Sep = () => (
  <span aria-hidden="true" className="shrink-0 text-[var(--muted)] rtl:-scale-x-100">
    <Icon name="chevronRight" size={16} />
  </span>
)

/** "› Release plan", after a title; nothing without a name. */
export const ThreadCrumb = ({ name }: { name: string | null }) =>
  name === null ? null : (
    <>
      <Sep />
      <span dir="auto" aria-current="page" data-crumb="thread" className="min-w-0 truncate text-[var(--ink-2)]">
        {name}
      </span>
    </>
  )

/**
 * The top bar over the wallpaper, Telegram macOS-style: Back (phone), a title capsule, the pin capsule and an actions
 * capsule. On a phone Back and one joined title-and-actions capsule sit in a grid (auto · 1fr), so the title takes
 * what's left and nothing overlaps, and the pin capsule takes its own line under the bar. On desktop the title capsule
 * takes the room the actions leave, at least a third of the bar however short the name; with a pin it fits its name
 * and the pin capsule takes the middle. A `ChatTitle` fills its capsule edge to edge, so the whole capsule is the button.
 */
export const TopBar = ({
  back,
  title,
  actions,
  pin,
  end,
  actionsDesktopOnly,
}: {
  back: ReactNode
  title: ReactNode
  actions: ReactNode | null
  /** The flow's pin capsule (PinCapsule): it draws nothing when there are no pins. */
  pin?: ReactNode
  /** After the actions, a round capsule of its own (a Bot chat's threads drawer on a phone). */
  end?: ReactNode
  /** The actions capsule has nothing on a phone: hide it there. */
  actionsDesktopOnly?: boolean
}) => {
  const { narrow } = useShell()
  // On Android the glass is a layer of its own, on each capsule: on the `contents` wrapper it would cover the whole bar.
  const fill = narrow ? null : <GlassFill />
  return (
    <header
      data-topbar=""
      data-narrow={narrow ? "" : undefined}
      className={cn(
        "glass-top relative items-center gap-2",
        !narrow
          ? "flex"
          : end
            ? "grid grid-cols-[auto_minmax(0,1fr)_auto]"
            : back
              ? "grid grid-cols-[auto_minmax(0,1fr)]"
              : "grid grid-cols-[minmax(0,1fr)]",
      )}
    >
      {back}
      {/* Narrow, the title and actions join into one capsule; else the wrapper is `display: contents`. */}
      <div
        data-bar=""
        data-glass={narrow ? "" : undefined}
        className={cn("glass-pill relative", narrow ? "flex min-w-0 items-center" : "contents")}
      >
        {narrow ? <GlassFill /> : null}
        <div
          data-title=""
          data-glass={narrow ? undefined : ""}
          className={cn(
            "glass-pill flex min-w-0 flex-1 items-center has-[>[data-chat-title]]:p-0",
            narrow ? "gap-2 pe-2" : "relative min-w-1/3 gap-3 pe-5",
          )}
        >
          {fill}
          {title}
        </div>
        {actions === null ? null : (
          <div
            data-header-actions=""
            data-glass={narrow ? undefined : ""}
            className={cn(
              "glass-pill ms-auto flex shrink-0 items-center gap-1.5 px-2",
              !narrow && "relative",
              actionsDesktopOnly && "max-md:hidden",
            )}
          >
            {fill}
            {actions}
            <ChatMoreButton />
          </div>
        )}
      </div>
      {end}
      {pin}
    </header>
  )
}

/** The first capsule of a page's top bar: Back with one pane, else the chat list's button. */
export const BackPill = () => {
  const { single, listShown, toggleList } = useShell()
  return (
    <button
      type="button"
      aria-label={single ? t("common.back") : t(listShown ? "hideList" : "showList")}
      {...(single ? {} : { "aria-expanded": listShown })}
      data-glass=""
      data-lead=""
      className="glass-pill relative flex w-12 shrink-0 items-center justify-center"
      onClick={single ? back : toggleList}
    >
      <GlassFill />
      <Icon name={single ? "back" : "sidebar"} size={20} />
    </button>
  )
}

/**
 * Who the chat is with, the same in every header (DM, Group, room, Bot): photo, name, one line under it. The whole title
 * is one button (Telegram), filling its capsule or row: it opens the profile, or the settings of a Group, room or Bot.
 */
export const ChatTitle = (o: {
  avatar: ReactNode
  name: string
  /** After the name: a Bot badge, a "› thread" crumb. */
  after?: ReactNode
  sub: ReactNode
  /** The sub line is live state (a Bot's), read out as it changes. */
  live?: boolean
  label: string
  onClick: () => void
  disabled?: boolean
  className?: string
}) => (
  <button
    type="button"
    aria-label={`${o.name}, ${o.label}`}
    data-chat-title=""
    disabled={o.disabled}
    className={cn(
      "flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch rounded-full p-1 pe-5 text-start disabled:cursor-default max-md:gap-2 max-md:pe-2",
      o.className,
    )}
    onClick={o.onClick}
  >
    {o.avatar}
    <span className="min-w-0 flex-1">
      <span data-crumbs="" className="flex min-w-0 items-center gap-1.5 text-[17px] font-semibold max-md:text-[18px]">
        <span dir="auto" className="truncate">
          {o.name}
        </span>
        {o.after}
      </span>
      <span
        dir="auto"
        {...(o.live ? { role: "status", "aria-live": "polite" as const } : {})}
        className="block truncate text-[12.5px] leading-4 font-normal text-[var(--muted)] max-md:text-[13.5px] max-md:leading-[18px]"
      >
        {o.sub}
      </span>
    </span>
  </button>
)

// Port of apps/web/src/features/conversation/topbar.ts: the top bar's capsules, the chat title, the thread crumb.
// The web and Android use it; iOS screens get the native Stack header instead (./NativeHeader.tsx).
import type { ReactNode } from "react"
import { back, homeHref, navigate } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { cn, Icon } from "../../ui/index.ts"
import { GlassFill } from "../../ui/GlassFill"

export { RoomGlyph } from "../group/header.tsx"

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
}) => (
  <header
    data-topbar=""
    className={cn(
      "glass-top relative flex items-center gap-2 max-md:grid",
      end ? "max-md:grid-cols-[auto_minmax(0,1fr)_auto]" : "max-md:grid-cols-[auto_minmax(0,1fr)]",
    )}
  >
    {back}
    {/* On a phone the title and actions join into one capsule; on desktop the wrapper is `display: contents`. */}
    <div data-bar="" data-glass="" className="glass-pill relative flex min-w-0 items-center md:contents">
      <GlassFill />
      <div
        data-title=""
        className="glass-pill flex min-w-0 items-center gap-3 pe-5 has-[>[data-chat-title]]:p-0 flex-1 max-md:gap-2 max-md:pe-2 md:min-w-1/3"
      >
        {title}
      </div>
      {actions === null ? null : (
        <div
          data-header-actions=""
          className={cn(
            "glass-pill ms-auto flex shrink-0 items-center gap-1.5 px-2",
            actionsDesktopOnly && "max-md:hidden",
          )}
        >
          {actions}
        </div>
      )}
    </div>
    {end}
    {pin}
  </header>
)

/** Back to `href` (the chat list unless given), a round capsule of its own on a phone. Native: pops the stack. */
export const BackPill = ({ href = homeHref }: { href?: string }) => (
  <button
    type="button"
    aria-label={t("common.back")}
    data-glass=""
    className="glass-pill relative flex w-12 shrink-0 items-center justify-center md:hidden"
    onClick={() => void (process.env.ONE_PLATFORM === "web" ? navigate(href) : back())}
  >
    <GlassFill />
    <Icon name="back" size={20} />
  </button>
)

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

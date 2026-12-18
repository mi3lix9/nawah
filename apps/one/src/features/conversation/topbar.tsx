// Port of apps/web/src/features/conversation/topbar.ts: the top bar's capsules, the chat title, the thread crumb.
// The web and Android use it; iOS screens get the native Stack header instead (./NativeHeader.tsx).
import type { ReactNode } from "react"
import { back, homeHref, navigate } from "../../app/nav.ts"
import { t } from "../../i18n.ts"
import { cn, Icon } from "../../ui/index.ts"
import { SidebarToggle } from "../shell/SidebarToggle.tsx"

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

/** A room's icon: its emoji, or # without one. */
export const RoomGlyph = ({ icon, size = 17 }: { icon: string | null; size?: number }) =>
  icon ? (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center leading-none"
      style={{ width: size + 2, height: size + 2, fontSize: size }}
    >
      {icon}
    </span>
  ) : (
    <Icon name="hash" size={size} />
  )

/**
 * The top bar over the wallpaper: Back (phone), a title capsule and an actions capsule. On a phone Back and one joined
 * title-and-actions capsule sit in a grid (auto · 1fr), so the title takes what's left and nothing overlaps.
 */
export const TopBar = ({
  back,
  title,
  actions,
  end,
  actionsDesktopOnly,
}: {
  back: ReactNode
  title: ReactNode
  actions: ReactNode | null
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
    <SidebarToggle reopen className="glass-pill h-auto w-12 self-stretch" />
    {back}
    {/* On a phone the title and actions join into one capsule; on desktop the wrapper is `display: contents`. */}
    <div data-bar="" className="glass-pill flex min-w-0 items-center md:contents">
      <div
        data-title=""
        className="glass-pill flex min-w-0 items-center gap-3 pe-5 max-md:flex-1 max-md:gap-2 max-md:pe-2"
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
  </header>
)

/** Back to `href` (the chat list unless given), a round capsule of its own on a phone. Native: pops the stack. */
export const BackPill = ({ href = homeHref }: { href?: string }) => (
  <button
    type="button"
    aria-label={t("common.back")}
    className="glass-pill flex w-12 shrink-0 items-center justify-center md:hidden"
    onClick={() => void (process.env.ONE_PLATFORM === "web" ? navigate(href) : back())}
  >
    <Icon name="back" size={20} />
  </button>
)

/**
 * Who the chat is with, the same in every top bar (DM, Group, Bot): photo, name, one line under it. The whole title is
 * one button (Telegram): it opens the profile, or the settings of a Group or Bot of mine.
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
}) => (
  <button
    type="button"
    aria-label={`${o.name}, ${o.label}`}
    data-chat-title=""
    className="-my-1 -ms-1 flex min-w-0 flex-1 items-center gap-3 rounded-full py-1 ps-1 pe-2 text-start hover:bg-[var(--hover)]"
    onClick={o.onClick}
  >
    {o.avatar}
    <span className="min-w-0 flex-1">
      <span className="flex min-w-0 items-center gap-1.5 text-[17px] font-semibold">
        <span dir="auto" className="truncate">
          {o.name}
        </span>
        {o.after}
      </span>
      <span
        dir="auto"
        {...(o.live ? { role: "status", "aria-live": "polite" as const } : {})}
        className="block truncate text-xs font-normal text-[var(--muted)]"
      >
        {o.sub}
      </span>
    </span>
  </button>
)

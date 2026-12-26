// The tabs at the bottom of the list, on every platform: Chats, Feed (once I subscribe to a channel, per Settings ›
// Feed), Contacts, Settings; a company server: Home, People, Settings. My photo is the Settings tab, with the account
// menu on a right click or a long press.
import {
  channelMuted,
  chatsChannelRows,
  feedTabShown,
  feedUnread,
  homeUnread,
  presenceOf,
  type Store,
} from "@nawah/client"
import { Link } from "one"
import type { ReactNode } from "react"
import {
  type AppRoute,
  contactsHref,
  feedHref,
  homeHref,
  settingsHref,
  settingsRoute,
  useAddress,
} from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { myStatus } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon } from "../../ui/index.ts"
import { AccountMenu } from "./AccountMenu.tsx"
import { PersonAvatar } from "./avatars.tsx"
import { useMuteClock } from "./clock.ts"
import { closeFind } from "./findState.ts"
import { listToTop } from "./listTop.ts"
import { Said } from "./Said.tsx"
import { homeTab, peopleTab, type Tab } from "./tabs.ts"

/** Which tab the route is under: Chats (chats, Groups, channels opened there), Feed, Contacts or Settings. */
export const tabOf = (route: AppRoute): Tab =>
  route._tag === "Contacts"
    ? "contacts"
    : route._tag === "Feed" || (route._tag === "Channel" && route.from === "feed")
      ? "feed"
      : settingsRoute(route) !== null
        ? "settings"
        : "chats"

/** What the list pane is called while that tab is open. */
export const tabLabel = (tab: Tab, store: Store) =>
  tab === "contacts"
    ? peopleTab(store).label
    : tab === "settings"
      ? t("tabs.settings")
      : tab === "feed"
        ? t("feed.title")
        : homeTab(store).label

const ROOTS: Readonly<Record<Tab, string>> = {
  chats: homeHref,
  feed: feedHref,
  contacts: contactsHref,
  settings: settingsHref(),
}

const TabLink = (o: {
  href: string
  label: string
  active: boolean
  icon: ReactNode
  badge?: number
  /** Something new, without a count (the Feed). */
  dot?: boolean
  /** Only the icon, in the strip of a closed list. */
  stacked: boolean
  onAgain: (e: { preventDefault: () => void }) => void
}) => (
  <Link href={o.href as never} asChild>
    <a
      href={o.href}
      aria-current={o.active ? "page" : undefined}
      {...(o.active ? { onClick: o.onAgain } : {})}
      className={cn(
        "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-control text-tiny",
        o.stacked && "min-h-hit",
        o.active ? "font-bold text-accent-text" : "font-medium text-muted hover:text-ink",
      )}
    >
      <span aria-hidden="true" className="relative flex h-6 items-center justify-center">
        {o.icon}
        {o.dot && !o.badge ? (
          <span
            aria-hidden="true"
            data-tab-dot=""
            className="absolute -top-0.5 -end-1.5 h-2.5 w-2.5 rounded-pill bg-accent ring-2 ring-bg"
          />
        ) : null}
        {o.badge ? (
          <span className="absolute -top-1.5 start-3.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-accent px-1 text-tiny leading-none font-semibold text-accent-ink">
            {o.badge > 99 ? "99+" : String(o.badge)}
          </span>
        ) : null}
      </span>
      <span className={o.stacked ? "sr-only" : "w-full truncate text-center"}>{o.label}</span>
      {o.badge ? <Said words={[t("list.unreadCount", { count: o.badge })]} /> : null}
    </a>
  </Link>
)

/** `stacked`: icons over each other, in the strip of a closed list. */
export const TabBar = ({ tab, stacked = false }: { tab: Tab; stacked?: boolean }) => {
  const { path, side } = useAddress()
  /** The open tab again: its list goes to the top, and what is open over it closes. */
  const shared = {
    stacked,
    onAgain: (e: { preventDefault: () => void }) => {
      if (tab === "feed") setUi((u) => ({ feedTap: u.feedTap + 1 }))
      else listToTop(tab)
      if (side === null && path === ROOTS[tab]) e.preventDefault()
      closeFind()
    },
  }
  const { store } = useSessionState()
  const now = useMuteClock(store.home)
  const me = store.me
  const status = me ? myStatus(store, me) : null
  const settings = (
    <TabLink
      {...shared}
      href={settingsHref()}
      label={t("tabs.settings")}
      active={tab === "settings"}
      icon={
        me && status ? (
          <PersonAvatar person={me.person} size={24} dot={status.dnd ? "dnd" : presenceOf(store, me)} />
        ) : (
          <Icon name="user" size={22} />
        )
      }
    />
  )
  return (
    <nav
      aria-label={t("main")}
      className={cn(
        "flex shrink-0 border-t border-glass-border max-md:pb-[env(safe-area-inset-bottom)]",
        stacked ? "py-1" : "px-2",
      )}
    >
      <div className={cn("flex min-w-0 flex-1", stacked ? "flex-col" : "h-bar")}>
        <TabLink
          {...shared}
          href={homeHref}
          label={homeTab(store).label}
          active={tab === "chats"}
          icon={<Icon name={homeTab(store).icon} size={22} />}
          badge={
            homeUnread(store, now) +
            chatsChannelRows(store, null, now).filter((r) => r.unreadPosts > 0 && !channelMuted(r, now)).length
          }
        />
        {feedTabShown(store) ? (
          <TabLink
            {...shared}
            href={feedHref}
            label={t("feed.title")}
            active={tab === "feed"}
            icon={<Icon name="megaphone" size={22} />}
            dot={feedUnread(store, null, now) > 0}
          />
        ) : null}
        <TabLink
          {...shared}
          href={contactsHref}
          label={peopleTab(store).label}
          active={tab === "contacts"}
          icon={<Icon name={peopleTab(store).icon} size={22} />}
        />
        {me ? (
          <AccountMenu me={me} className="flex min-w-0 flex-1 outline-none">
            {settings}
          </AccountMenu>
        ) : (
          settings
        )}
      </div>
    </nav>
  )
}

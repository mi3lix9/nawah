// Android's tab bar, in place of the stock Material one (Linear's): a compact glass pill of icons floating at the
// bottom start, the selected tab lit by a lens that springs between them, and the tab's main action (New chat, New
// channel, Add contact) as its own round button at the bottom end. The lists scroll under both (TAB_CLEARANCE).
import { can, feedTabShown, homeGroup, homeUnread, isWorkspace } from "@nawah/client"
import { One, router, usePathname } from "one"
import { openSheet, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Icon, type IconName } from "../../ui/index.ts"
import { GlassFill } from "../../ui/GlassFill"
import { homeTab, newWords, peopleTab } from "./tabs.ts"

/** Bottom padding a tab's list needs so its last row clears the floating bar. */
export const TAB_CLEARANCE = "calc(env(safe-area-inset-bottom) + 96px)"

const ITEM = 52
const GAP = 2

interface TabDef {
  readonly href: string
  readonly icon: IconName
  readonly label: string
  readonly on: (path: string) => boolean
}

export const FloatingTabs = () => {
  const path = usePathname()
  const { store } = useSessionState()
  const unread = homeUnread(store)
  const tabs: ReadonlyArray<TabDef> = [
    { href: "/", ...homeTab(store), on: (p) => p === "/" },
    ...(feedTabShown(store)
      ? [
          {
            href: "/feed",
            icon: "megaphone" as const,
            label: t("feed.title"),
            on: (p: string) => p.startsWith("/feed"),
          },
        ]
      : []),
    { href: "/contacts", ...peopleTab(store), on: (p) => p.startsWith("/contacts") },
    { href: "/settings", icon: "gear", label: t("tabs.settings"), on: (p) => p.startsWith("/settings") },
  ]
  const index = Math.max(
    0,
    tabs.findIndex((x) => x.on(path)),
  )
  const current = tabs[index]!
  const home = homeGroup(store)
  const action =
    current.href === "/"
      ? { label: newWords(store), icon: "compose" as const, run: () => setUi({ newOpen: true }) }
      : current.href === "/feed"
        ? { label: t("channel.new"), icon: "plus" as const, run: () => setUi({ newOpen: true, newKind: "chat" }) }
        : current.href === "/contacts" && isWorkspace(store)
          ? home && can(home.myPermissions, "CreateInvites")
            ? {
                label: t("group.invite"),
                icon: "userPlus" as const,
                run: () => openSheet({ _tag: "AddMembers", groupId: home.group.id }),
              }
            : null
          : current.href === "/contacts"
            ? {
                label: t("contacts.addPerson"),
                icon: "userPlus" as const,
                run: () => openSheet({ _tag: "PickPeople", target: "contact", key: null }),
              }
            : null
  const go = (tab: TabDef) => {
    if (tab === current) return
    One.Haptics.selection()
    router.navigate(tab.href as never)
  }
  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between px-4"
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)" }}
    >
      <nav
        aria-label={t("tabs.label")}
        data-glass=""
        className="pointer-events-auto relative flex items-center rounded-full p-1 shadow-[0_10px_30px_-10px_rgb(0_0_0/0.35)]"
        style={{ gap: GAP }}
      >
        <GlassFill strong />
        {/* The lens under the selected tab; it springs to the next one. */}
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 rounded-full bg-[color-mix(in_srgb,var(--ink)_9%,transparent)]"
          style={{
            left: 4,
            width: ITEM,
            transform: `translateX(${index * (ITEM + GAP)}px)`,
            transition: "transform 320ms cubic-bezier(0.3, 1.35, 0.5, 1)",
          }}
        />
        {tabs.map((tab, i) => (
          <button
            key={tab.href}
            type="button"
            role="tab"
            aria-selected={i === index}
            aria-label={tab.href === "/" && unread > 0 ? `${tab.label}, ${unread}` : tab.label}
            onClick={() => go(tab)}
            className="relative flex h-12 items-center justify-center rounded-full"
            style={{ width: ITEM, color: i === index ? "var(--ink)" : "var(--muted)" }}
          >
            <Icon name={tab.icon} size={23} />
            {tab.href === "/" && unread > 0 ? (
              <span
                aria-hidden="true"
                className="absolute top-1.5 end-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[11px] font-bold text-[var(--accent-ink)] ring-2 ring-[var(--bg)]"
              >
                {unread > 99 ? "99+" : unread}
              </span>
            ) : null}
          </button>
        ))}
      </nav>
      {action ? (
        <button
          key={current.href}
          type="button"
          aria-label={action.label}
          onClick={() => {
            One.Haptics.impact("light")
            action.run()
          }}
          className="fab-in pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)] shadow-[0_10px_24px_-8px_var(--accent)]"
        >
          <Icon name={action.icon} size={24} />
        </button>
      ) : null}
    </div>
  )
}

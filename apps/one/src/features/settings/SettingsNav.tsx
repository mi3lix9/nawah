// Port of apps/web/src/features/settings/view.ts (SectionList, SettingsNav): the profile card and the sections.
// The web shows it as the sidebar card's second column (or the whole phone screen at /settings); native's Settings tab.
import type { PersonWithStatus } from "@nawah/contracts"
import { dotLabel } from "@nawah/ui/names"
import {
  privacyKeyOf,
  settingsHref,
  settingsRoute,
  type SettingsPage,
  underSecurity,
  useAppRoute,
} from "../../app/nav.ts"
import { type AllKey, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Avatar, cn, type IconName } from "../../ui/index.ts"
import { Chevron, RowLink, Tile } from "./parts.tsx"
import { usePhoto } from "./photo.ts"
import { SidebarToggle } from "../shell/SidebarToggle.tsx"

const web = process.env.ONE_PLATFORM === "web"

/** The sections of the list, in order. Profile is the account card at the top, not a row. */
const SECTIONS: ReadonlyArray<
  readonly [AllKey, ReadonlyArray<readonly [SettingsPage, AllKey, IconName, /** tile color */ string]>]
> = [
  [
    "mySettings.app",
    [
      ["chat", "home.chat", "chat", "#3b82f6"],
      ["language", "me.language", "globe", "#8b5cf6"],
    ],
  ],
  [
    "mySettings.botsSection",
    [
      ["computers", "me.computers", "laptop", "#f97316"],
      ["bots", "me.bots", "bot", "#14b8a6"],
    ],
  ],
  [
    "mySettings.account",
    [
      ["contacts", "contacts.title", "contacts", "#f59e0b"],
      ["security", "privacy.title", "shield", "#64748b"],
    ],
  ],
]

export const titleOf = (page: SettingsPage) => {
  const key = privacyKeyOf(page)
  if (key) return t(`privacy.key.${key}`)
  if (page === "blocked") return t("blocked.title")
  return t(SECTIONS.flatMap(([, items]) => items).find(([p]) => p === page)?.[1] ?? "mySettings.profile")
}

/** Which page shows: /settings and /me land on Profile; Status moved to the account menu, its old page opens Profile. */
export const shownOf = (page: SettingsPage | null): SettingsPage =>
  page === null || page === "status" ? "profile" : page

const useStatus = (me: PersonWithStatus) => useSessionState().store.presence[me.person.id] ?? me.status

/** My avatar with my status dot. */
export const MeAvatar = ({ me, size, alt }: { me: PersonWithStatus; size: number; alt?: string }) => {
  const s = useStatus(me)
  const photo = usePhoto(me.person)
  return (
    <Avatar
      name={me.person.displayName}
      color={me.person.avatarColor}
      size={size}
      dot={alt ? null : s.dnd ? "dnd" : s.presence}
      photo={photo}
      {...(alt ? { alt } : {})}
    />
  )
}

const SectionList = ({ me, shown }: { me: PersonWithStatus; shown: SettingsPage | null }) => {
  const status = useStatus(me)
  const custom = status.custom ? `${status.custom.emoji ?? ""} ${status.custom.text ?? ""}`.trim() : ""
  const line = [dotLabel(status.dnd ? "dnd" : status.presence), custom].filter(Boolean).join(" · ")
  return (
    // w-full: a native scroll view sizes its content to the content, not to itself.
    <div className="flex w-full flex-col gap-5 px-3 pt-5 pb-8">
      {web ? (
        <div className="flex items-center gap-1">
          <SidebarToggle reopen />
          <h1 className="px-2 text-xl font-semibold tracking-tight">{t("tabs.settings")}</h1>
        </div>
      ) : null}
      <RowLink
        href={settingsHref("profile")}
        aria-label={t("profileOf", { name: me.person.displayName })}
        {...(shown === "profile" ? { "aria-current": "page" as const } : {})}
        className={cn(
          "flex items-center gap-3 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-3 shadow-xs transition-colors hover:bg-[var(--hover)]",
          shown === "profile" && "md:border-[var(--ink-2)]",
        )}
      >
        <MeAvatar me={me} size={44} />
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate text-[15px] font-semibold">
            {me.person.displayName}
          </span>
          <span className="block truncate text-xs text-[var(--muted)]">
            <span dir="ltr">{`@${me.person.handle}`}</span>
            {` · ${line}`}
          </span>
        </span>
        <Chevron />
      </RowLink>
      {SECTIONS.map(([section, items]) => (
        <section key={section} aria-label={t(section)}>
          <h3 className="px-2 pb-1 text-xs font-medium text-[var(--muted)]">{t(section)}</h3>
          <ul className="flex flex-col gap-0.5">
            {items.map(([p, title, icon, color]) => {
              const on = shown === p || (p === "security" && underSecurity(shown))
              return (
                <li key={p}>
                  <RowLink
                    href={settingsHref(p)}
                    {...(on ? { "aria-current": "page" as const } : {})}
                    className={cn(
                      "flex h-10 items-center gap-3 rounded-lg px-2 text-sm transition-colors hover:bg-[var(--hover)]",
                      on && "md:bg-[var(--hover)] md:font-medium",
                    )}
                  >
                    <Tile icon={icon} color={color} size={26} />
                    <span className="min-w-0 flex-1 truncate">{t(title)}</span>
                    <Chevron className="md:hidden" />
                  </RowLink>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** The section list. On the web the page beside it is current (Profile at /settings); native's tab has none. */
export const SettingsNav = () => {
  const me = useSessionState().store.me
  const route = settingsRoute(useAppRoute())
  const shown = web && route ? shownOf(route.page) : null
  return (
    <nav aria-label={t("tabs.settings")} className="min-h-0 flex-1 overflow-y-auto">
      {me ? <SectionList me={me} shown={shown} /> : null}
    </nav>
  )
}

// Port of apps/web/src/features/settings/view.ts (SectionList, SettingsNav): the profile card and the sections.
// The Settings tab's list.
import type { PersonWithStatus, ServerInfo } from "@nawah/contracts"
import { timeLabel } from "@nawah/client"
import {
  privacyKeyOf,
  settingsHref,
  settingsRoute,
  type SettingsPage,
  underSecurity,
  useAppRoute,
} from "../../app/nav.ts"
import { type AllKey, t } from "../../i18n.ts"
import { customWords } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { useAuth, useSessionState } from "../../session/provider.tsx"
import { Avatar, cn, Icon, type IconName, StatusDot } from "../../ui/index.ts"
import { useDeletedGroups } from "../group/deleted.ts"
import { useStatusActions } from "../status/actions.ts"
import { RulesRow } from "../statusRules/RulesRow.tsx"
import { Chevron, RowLink, Tile } from "./parts.tsx"
import { usePhoto } from "./photo.ts"
import { useListTop } from "../shell/listTop.ts"
import { TabHeader } from "../shell/TabHeader.tsx"

/** The sections of the list, in order. Profile is the account card at the top, not a row. */
const SECTIONS: ReadonlyArray<
  readonly [AllKey, ReadonlyArray<readonly [SettingsPage, AllKey, IconName, /** tile color */ string]>]
> = [
  [
    "mySettings.app",
    [
      ["chat", "home.chat", "chat", "#3b82f6"],
      ["folders", "folders.title", "folder", "#0ea5e9"],
      ["stickers", "stickers.title", "sticker", "#eab308"],
      ["feed", "feed.title", "megaphone", "#f97316"],
      ["stories", "story.settingsTitle", "camera", "#ec4899"],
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
  ["mySettings.account", [["security", "privacy.title", "shield", "#64748b"]]],
]

/** The page exists on this server: its owner didn't turn off what it is about, and a workspace's one list has no folders. */
export const pageShown = (page: SettingsPage, { rules }: ServerInfo) =>
  page === "stories"
    ? rules.stories
    : page === "feed"
      ? rules.channels
      : page === "folders"
        ? rules.mode !== "workspace"
        : true

export const titleOf = (page: SettingsPage) => {
  const key = privacyKeyOf(page)
  if (key) return t(`privacy.key.${key}`)
  if (page === "blocked") return t("blocked.title")
  if (page === "contacts") return t("contacts.title")
  if (page === "status-rules") return t("rules.title")
  if (page === "places") return t("rules.places")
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

/** Status, under my profile: my custom status (tap to set it, ✕ clears it), then Online or Do not disturb. */
const StatusPicker = ({ me, shown }: { me: PersonWithStatus; shown: SettingsPage | null }) => {
  const st = useStatus(me)
  const actions = useStatusActions()
  const custom = st.custom ? customWords(st.custom) : ""
  return (
    <section aria-label={t("me.status")} className="flex flex-col gap-2">
      <h3 className="px-2 text-xs font-medium text-[var(--muted)] max-md:text-[13px]">{t("me.status")}</h3>
      <div className="flex items-center gap-1 rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs">
        <button
          type="button"
          onClick={() => openSheet({ _tag: "Status" })}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2 text-start text-sm transition-colors hover:bg-[var(--hover)] max-md:min-h-[54px] max-md:px-4 max-md:text-[16px]"
        >
          {custom ? (
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate font-medium">
                {custom}
              </span>
              {st.custom?.until ? (
                <span className="block truncate text-xs text-[var(--muted)]">
                  {t("me.clearsAt", { time: timeLabel(st.custom.until) })}
                </span>
              ) : null}
            </span>
          ) : (
            <>
              <Icon name="smile" size={18} className="text-[var(--muted)]" />
              <span className="min-w-0 flex-1 truncate text-[var(--muted)]">{t("setStatus")}</span>
            </>
          )}
        </button>
        {custom ? (
          <button
            type="button"
            aria-label={t("clearStatus")}
            onClick={() => void actions.clear()}
            className="me-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <Icon name="close" size={14} />
          </button>
        ) : null}
      </div>
      <div
        role="radiogroup"
        aria-label={t("me.status")}
        className="flex gap-1 rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-1 shadow-xs"
      >
        {([false, true] as const).map((dnd) => {
          const on = st.dnd === dnd
          return (
            <button
              key={String(dnd)}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => (on ? undefined : void actions.toggleDnd())}
              className={cn(
                "flex h-9 flex-1 items-center justify-center gap-2 rounded-lg text-sm transition-colors max-md:h-11 max-md:text-[15px]",
                on
                  ? "bg-[var(--surface-2)] font-semibold text-[var(--ink)] shadow-xs"
                  : "text-[var(--muted)] hover:bg-[var(--hover)]",
              )}
            >
              <span aria-hidden="true" className="flex">
                <StatusDot dot={dnd ? "dnd" : "online"} size={8} />
              </span>
              {dnd ? t("presence.dnd") : t("presence.online")}
            </button>
          )
        })}
      </div>
      <RulesRow current={shown === "status-rules" || shown === "places"} />
    </section>
  )
}

const SectionList = ({ me, shown }: { me: PersonWithStatus; shown: SettingsPage | null }) => {
  const { list: deleted } = useDeletedGroups()
  const auth = useAuth()
  const { server, stickers } = useSessionState().store
  return (
    // w-full: a native scroll view sizes its content to the content, not to itself.
    <div className="flex w-full flex-col gap-5 px-3 pt-5 pb-8 max-md:px-4 max-md:pt-1">
      <RowLink
        href={settingsHref("profile")}
        aria-label={t("profileOf", { name: me.person.displayName })}
        {...(shown === "profile" ? { "aria-current": "page" as const } : {})}
        className="flex flex-col items-center gap-1 rounded-xl px-3 pt-2 pb-3 text-center transition-colors hover:bg-[var(--hover)]"
      >
        <MeAvatar me={me} size={80} />
        <span dir="auto" className="mt-2 block max-w-full truncate text-lg font-semibold">
          {me.person.displayName}
        </span>
        <span dir="ltr" className="block max-w-full truncate text-xs text-[var(--muted)]">
          {`@${me.person.handle}`}
        </span>
        <span
          className={cn(
            "mt-2 rounded-full px-3 py-1 text-xs font-medium text-[var(--accent)]",
            shown === "profile" ? "bg-[var(--accent-soft)]" : "bg-[var(--surface-2)]",
          )}
        >
          {t("editProfile")}
        </span>
      </RowLink>
      <StatusPicker me={me} shown={shown} />
      {SECTIONS.map(([section, items]) => (
        <section key={section} aria-label={t(section)}>
          <h3 className="px-2 pb-1 text-xs font-medium text-[var(--muted)] max-md:pb-2 max-md:text-[13px]">
            {t(section)}
          </h3>
          {/* Phone: one card per section, like the Status card above it (Telegram's grouped settings). */}
          <ul className="flex flex-col gap-0.5 max-md:gap-0 max-md:divide-y max-md:divide-[var(--rule)] max-md:overflow-hidden max-md:rounded-xl max-md:border max-md:border-[var(--rule)] max-md:bg-[var(--bg)] max-md:shadow-xs">
            {items
              // A server from before stickers has no packs to set up.
              .filter(([p]) => pageShown(p, server) && (p !== "stickers" || stickers !== null))
              .map(([p, title, icon, color]) => {
                const on = shown === p || (p === "security" && underSecurity(shown))
                return (
                  <li key={p}>
                    <RowLink
                      href={settingsHref(p)}
                      {...(on ? { "aria-current": "page" as const } : {})}
                      className={cn(
                        "flex h-10 items-center gap-3 rounded-lg px-2 text-sm transition-colors hover:bg-[var(--hover)] active:bg-[var(--hover)] max-md:h-[54px] max-md:rounded-none max-md:px-4 max-md:text-[16px]",
                        on && "md:bg-[var(--hover)] md:font-medium",
                      )}
                    >
                      <Tile icon={icon} color={color} size={30} />
                      <span className="min-w-0 flex-1 truncate">{t(title)}</span>
                      <Chevron className="md:hidden" />
                    </RowLink>
                  </li>
                )
              })}
            {section === "mySettings.account" && deleted?.length ? (
              <li>
                <RowLink
                  href={settingsHref("deleted")}
                  className="flex h-10 items-center gap-3 rounded-lg px-2 text-sm transition-colors hover:bg-[var(--hover)] active:bg-[var(--hover)] max-md:h-[54px] max-md:rounded-none max-md:px-4 max-md:text-[16px]"
                >
                  <Tile icon="trash" color="#64748b" size={30} />
                  <span className="min-w-0 flex-1 truncate">{t("gs.deletedGroups")}</span>
                  <span className="text-[var(--muted)]">{deleted.length}</span>
                  <Chevron className="md:hidden" />
                </RowLink>
              </li>
            ) : null}
            {section === "mySettings.account" ? (
              <li>
                <button
                  type="button"
                  onClick={() => void auth.signOut()}
                  className="flex h-10 w-full items-center gap-3 rounded-lg px-2 text-start text-sm text-[var(--danger)] transition-colors hover:bg-[var(--hover)] active:bg-[var(--hover)] max-md:h-[54px] max-md:rounded-none max-md:px-4 max-md:text-[16px]"
                >
                  <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md bg-[var(--danger-soft)]">
                    <Icon name="logout" size={15} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{t("common.signOut")}</span>
                </button>
              </li>
            ) : null}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** The section list. The page beside it is current (Profile at /settings). */
export const SettingsNav = () => {
  const top = useListTop("settings")
  const me = useSessionState().store.me
  const route = settingsRoute(useAppRoute())
  const shown = route ? shownOf(route.page) : null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabHeader titled title={t("tabs.settings")} />
      <nav ref={top} aria-label={t("tabs.settings")} className="min-h-0 flex-1 overflow-y-auto">
        {me ? <SectionList me={me} shown={shown} /> : null}
      </nav>
    </div>
  )
}

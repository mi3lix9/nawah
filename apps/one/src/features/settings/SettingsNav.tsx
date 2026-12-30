// The Settings tab: search, my profile, status, and every page with what it is set to now. The order is how often people come
// for each.
import { type AllKey, iso, t } from "../../i18n.ts"
import { isWorkspace, stickerLibrary, type Store } from "@nawah/client"
import { Link } from "one"
import { type ReactNode, type Ref, useState } from "react"
import { navigate, settingsHref, type SettingsPage, settingsRoute, settingsRow, useAppRoute } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { openSheet } from "../../app/ui.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  cn,
  Empty,
  type IconName,
  KeepLive,
  press,
  Row,
  RowGroup,
  SearchPill,
  Section,
  useRowInSight,
} from "../../ui/index.ts"
import { Places, useFoundPlaces } from "../shell/Places.tsx"
import { feedTabShown } from "@nawah/client"
import { formatNumber, locale } from "@nawah/ui/i18n"
import { serverLabel } from "../auth/ServerSheet.tsx"
import { useAuth } from "../../session/provider.tsx"
import { useDeletedGroups } from "../group/deleted.ts"
import { PersonAvatar } from "../shell/avatars.tsx"
import { plain } from "../shell/find.ts"
import { useListTop } from "../shell/listTop.ts"
import { TabHeader } from "../shell/TabHeader.tsx"
import { DndRow, StatusRow, useMyStatus } from "../status/rows.tsx"
import { openAccount } from "./AccountSheet.tsx"
import { pushWord, rulesWord, useThemeWord } from "./now.ts"
import { OfflineNote, useOffline } from "./pieces.tsx"
import { useHere, usePush } from "./push.ts"
import { findSettings, isSheet, type Setting } from "./search.ts"
import { searchField, skipToPage } from "./skip.ts"
import { UnderTabs } from "../shell/UnderTabs.tsx"

/** The page exists here for me: the server's owner didn't turn off what it is about, and I may see it. */
export const pageShown = (page: SettingsPage, store: Store) => {
  const { rules } = store.server
  return page === "stories"
    ? rules.stories
    : page === "feed"
      ? rules.channels
      : page === "company-groups"
        ? isWorkspace(store) && store.myServer.admin && rules.createGroups !== "off"
        : page === "server-settings" || page === "server-words"
          ? store.myServer.owner
          : page === "delete-account"
            ? store.server.accountDeletion
            : page === "reports"
              ? store.reports?.reviewer === true
              : page === "decisions"
                ? store.reports !== null
                : true
}

type Item = readonly [page: SettingsPage, icon: IconName, label: AllKey, value?: ReactNode, sub?: string]

const count = (n: number) => (n === 0 ? undefined : formatNumber(n))

/** Every page of the list by section, and what each is set to now. */
const useSections = (): ReadonlyArray<readonly [title: AllKey, items: ReadonlyArray<Item>]> => {
  const { store } = useSessionState()
  const { server } = useAuth()
  const push = usePush()
  const here = useHere()
  const theme = useThemeWord()
  const { list: deleted } = useDeletedGroups()
  const library = store.stickers === null ? null : stickerLibrary(store)
  const items: ReadonlyArray<readonly [AllKey, ReadonlyArray<Item>]> = [
    [
      "set.app",
      [
        ["notifications", "bell", "set.push", pushWord(push, here)],
        ["theme", "palette", "set.theme", theme],
        ["language", "globe", "me.language", locale() === "ar" ? "العربية" : "English"],
      ],
    ],
    [
      "set.chats",
      [
        ["folders", "folder", "set.folders", count(store.folders.folders.length)],
        // A server from before stickers has no packs to set up.
        ...(library
          ? [
              [
                "stickers",
                "sticker",
                "set.stickers",
                library.packs.length ? t("set.packs", { count: library.packs.length }) : undefined,
              ] as Item,
            ]
          : []),
        [
          "stories",
          "camera",
          "story.settingsTitle",
          store.stories?.settings ? t(store.stories.settings.enabled ? "set.on" : "set.off") : undefined,
        ],
        ["feed", "megaphone", "feed.title", t(feedTabShown(store) ? "set.on" : "set.off")],
        // Only while there is one that can still come back.
        ...(deleted?.length ? [["deleted", "trash", "gs.deletedGroups", count(deleted.length)] as Item] : []),
      ],
    ],
    [
      "set.safety",
      [
        ["privacy", "eye", "set.privacy"],
        ["blocked", "ban", "blocked.title", count(store.blocked.length)],
        ["devices", "laptop", "set.devices"],
        ["decisions", "shield", "report.mine"],
        ["account", "user", "set.account"],
      ],
    ],
    ["set.bots", [["bots", "bot", "set.botsTitle", count(store.bots.length)]]],
    [
      "set.nawah",
      [
        [
          "server",
          "server",
          isWorkspace(store) ? "set.company" : "set.server",
          store.server.name ?? serverLabel(server),
        ],
        ["company-groups", "users", "set.companyGroups"],
        ["about", "info", "set.about"],
      ],
    ],
  ]
  return items
    .map(([title, list]) => [title, list.filter(([p]) => pageShown(p, store))] as const)
    .filter(([, list]) => list.length > 0)
}

const ProfileCard = ({ current }: { current: boolean }) => {
  const me = useSessionState().store.me?.person
  const status = useMyStatus()
  if (!me || !status) return null
  const href = settingsHref("profile")
  return (
    <Link href={href as never} asChild>
      <a
        href={href}
        aria-current={current ? "page" : undefined}
        className={cn(
          // At large text "Edit" goes under the name, which would else break inside its words.
          "flex min-w-0 flex-wrap items-center gap-4 rounded-card p-3 text-start text-ink",
          current ? "bg-selected" : "bg-bubble",
          press,
        )}
      >
        <PersonAvatar person={me} size={64} dot={status.dnd ? "dnd" : status.presence} />
        <span className="flex min-w-32 flex-1 flex-col">
          <b dir="auto" className="text-title leading-tight font-bold wrap-break-word">
            {me.displayName}
          </b>
          <span className="self-start text-sub wrap-anywhere text-muted">{iso(`@${me.handle}`)}</span>
        </span>
        <span className="shrink-0 text-sub font-semibold text-accent-text">{t("set.edit")}</span>
      </a>
    </Link>
  )
}

const List = ({ current }: { current: SettingsPage | null }) => {
  const { store } = useSessionState()
  const sections = useSections()
  const { single } = useShell()
  const offline = useOffline()
  const at = (page: SettingsPage) => ({ current: current === page, href: settingsHref(page) })
  return (
    <>
      {single && offline ? <OfflineNote local={false} /> : null}
      <ProfileCard current={current === "profile"} />
      <Section title={t("me.status")}>
        <RowGroup>
          <StatusRow />
          <DndRow />
          <Row
            icon="clock"
            label={t("rules.title")}
            sub={t("set.rulesSub")}
            value={rulesWord(store, Date.now())}
            {...at("status-rules")}
          />
        </RowGroup>
      </Section>
      {sections.map(([title, items]) => (
        <Section key={title} title={t(title)}>
          <RowGroup>
            {items.map(([page, icon, label, value, sub]) => (
              <Row
                key={page}
                icon={icon}
                label={t(label)}
                {...at(page)}
                {...(value === undefined ? {} : { value })}
                {...(sub ? { sub } : {})}
              />
            ))}
            {title === "set.safety" ? (
              <Row icon="key" label={t("password")} onClick={() => openSheet({ _tag: "ChangePassword" })} />
            ) : null}
          </RowGroup>
        </Section>
      ))}
      <RowGroup className="my-2">
        <Row
          icon="logout"
          tone="danger"
          label={t("common.signOut")}
          flat
          onClick={() => openSheet({ _tag: "SignOut" })}
        />
      </RowGroup>
    </>
  )
}

/** The name with what was typed marked in it. */
const Marked = ({ words, query }: { words: string; query: string }) => {
  // Marks are found in the words as written; what matched another word of the setting has none.
  const at = plain(words).length === words.length ? plain(words).indexOf(plain(query.trim())) : -1
  if (at < 0) return words
  const end = at + query.trim().length
  return (
    <>
      {words.slice(0, at)}
      <mark className="rounded-tight bg-accent-soft font-semibold text-accent-text">{words.slice(at, end)}</mark>
      {words.slice(end)}
    </>
  )
}

/** The settings this account has that match what was typed, here and in the search over the chats. */
export const settingsFor = (store: Store, query: string) =>
  findSettings(
    query,
    ({ opens }) =>
      isSheet(opens)
        ? opens !== "MyInvite" || !isWorkspace(store)
        : pageShown(opens, store) && (opens !== "stickers" || store.stickers !== null),
    t,
  )

/** Where a setting is: its page, or its sheet over the screen I'm on. */
export const openSetting = ({ opens }: Setting) =>
  isSheet(opens)
    ? opens === "Account"
      ? openAccount()
      : openSheet({ _tag: opens })
    : void navigate(settingsHref(opens))

const Found = ({ query, onGo }: { query: string; onGo: () => void }) => {
  const { store } = useSessionState()
  const found = settingsFor(store, query)
  const places = useFoundPlaces(query)
  if (found.length + places.length === 0) return <Empty icon="search" title={t("find.none")} text={t("find.noneTry")} />
  const groups = new Map<AllKey, Array<Setting>>()
  for (const s of found) groups.set(s.under, [...(groups.get(s.under) ?? []), s])
  const settings = [...groups].map(([under, list]) => (
    <Section key={under} title={t(under)}>
      <RowGroup>
        {list.map((s) => {
          const label = <Marked words={t(s.label)} query={query} />
          const { opens } = s
          return opens === "Account" ? (
            <Row key={s.label} label={label} onClick={() => openAccount()} />
          ) : isSheet(opens) ? (
            <Row key={s.label} label={label} onClick={() => openSheet({ _tag: opens })} />
          ) : (
            <Row key={s.label} label={label} href={settingsHref(opens)} />
          )
        })}
      </RowGroup>
    </Section>
  ))
  return (
    <>
      {settings}
      {places.length > 0 ? <Places places={places} query={query.trim()} onGo={onGo} /> : null}
    </>
  )
}

export const SettingsNav = () => {
  const top = useListTop("settings")
  const { single } = useShell()
  const [query, setQuery] = useState("")
  const at = useAppRoute()
  // The policies open from Help and about.
  const route = at._tag === "Policy" ? ({ page: "about" } as const) : settingsRoute(at)
  // Beside the list, plain /settings shows Profile.
  const current = route && !single ? settingsRow(shownOf(route.page)) : null
  // A page opened from a link or from My account: its row comes into view.
  useRowInSight(top, current)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* No photo of mine beside the search: my card is right under it. */}
      <TabHeader
        title={t("tabs.settings")}
        lead={
          single ? null : (
            <button
              type="button"
              className="sr-only focus:not-sr-only focus:min-h-hit focus:shrink-0 focus:px-3 focus:text-sub focus:font-semibold focus:text-accent-text"
              onClick={skipToPage}
            >
              {t("set.skip")}
            </button>
          )
        }
      >
        <SearchPill
          ref={searchField as Ref<HTMLInputElement>}
          label={t("set.search")}
          value={query}
          onChange={setQuery}
          className="flex-1"
        />
      </TabHeader>
      <nav ref={top} aria-label={t("tabs.settings")} className="min-h-0 flex-1 overflow-y-auto">
        <KeepLive />
        <div className="flex w-full flex-col gap-1 px-3 pb-3">
          {query.trim() ? <Found query={query} onGo={() => setQuery("")} /> : <List current={current} />}
        </div>
        <UnderTabs />
      </nav>
    </div>
  )
}

/** Which page shows: /settings and /me land on Profile, and so does the old Status page, under Set a status. */
export const shownOf = (page: SettingsPage | null): SettingsPage =>
  page === null || page === "status" ? "profile" : page

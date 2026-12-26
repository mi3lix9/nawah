// The search, in the chat list's place: my last searches and recent chats before anything is typed, then what matches,
// by kind. Opening something keeps the words for next time.
import {
  applyGroupGet,
  directory,
  eachFew,
  homeRowActivity,
  homeRowKey,
  homeRowTitle,
  messageText,
  presenceOf,
  rowTime,
  shownName,
  whoOf,
} from "@nawah/client"
import type { HomeRow, Message } from "@nawah/contracts"
import { type ReactNode, useEffect } from "react"
import { channelHref, conversationHref, navigate, roomHref, settingsHref, type SettingsPage } from "../../app/nav.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Chip, cn, Empty, Icon, type IconName, useToast, KeepLive } from "../../ui/index.ts"
import { ringInside } from "../../ui/press.ts"
import { revealMessage } from "../conversation/reveal"
import { snippet, splitHits } from "../conversation/Search.tsx"
import { RoomGlyph } from "../group/header.tsx"
import { pageShown, titleOf } from "../settings/SettingsNav.tsx"
import { ChannelAvatar, PersonAvatar, WhoAvatar } from "./avatars.tsx"
import { hrefOf, RowPhoto } from "./ChatRow.tsx"
import { FIND_KINDS, findAll, type FoundChat, placeOf, plain, unloadedGroups, wordsOf } from "./find.ts"
import { foundIt, setFind } from "./findState.ts"

const PHOTO = 40
const PAGES: ReadonlyArray<readonly [SettingsPage, IconName]> = [
  ["profile", "user"],
  ["chat", "chat"],
  ["folders", "folder"],
  ["stickers", "sticker"],
  ["feed", "megaphone"],
  ["stories", "camera"],
  ["language", "globe"],
  ["computers", "laptop"],
  ["bots", "bot"],
  ["security", "shield"],
  ["blocked", "ban"],
  ["contacts", "contacts"],
]

const go = (href: string) => {
  foundIt()
  void navigate(href)
}

const Hits = ({ text, query }: { text: string; query: string }) =>
  splitHits(text, query.trim().replace(/^[@#]/, "")).map((p, i) =>
    p.hit ? (
      <mark key={i} className="bg-accent-soft font-semibold text-accent-text">
        {p.text}
      </mark>
    ) : (
      p.text
    ),
  )

const Line = ({ lead, onClick, children }: { lead: ReactNode; onClick: () => void; children: ReactNode }) => (
  <li>
    <button
      type="button"
      className={cn(
        "mx-2 flex min-h-13 w-[calc(100%-16px)] items-center gap-3 rounded-control px-2 py-1.5 text-start text-ink hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]",
        ringInside,
      )}
      onClick={onClick}
    >
      {lead}
      <span className="flex min-w-0 flex-1 flex-col">{children}</span>
    </button>
  </li>
)

/** What a list is, over it; `end` is its own button. */
const Part = ({
  title,
  end,
  note,
  children,
}: {
  title: string
  end?: ReactNode
  note?: string
  children: ReactNode
}) => (
  <section aria-label={title} className="flex flex-col pt-2">
    <div className="flex min-h-9 items-center px-4">
      <h2 className="m-0 min-w-0 flex-1 text-meta font-semibold text-muted">{title}</h2>
      {end}
    </div>
    <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
    {note ? <p className="m-0 px-4 py-2 text-meta text-muted">{note}</p> : null}
  </section>
)

export const FindPage = ({ now }: { now: number }) => {
  const { store } = useSessionState()
  const session = useSession()
  const toast = useToast()
  const query = useUi((u) => u.find?.query ?? "")
  const kind = useUi((u) => u.find?.kind ?? null)
  const last = useUi((u) => u.lastSearches)
  const q = wordsOf(query)
  const found = findAll(store, query, kind)
  const pages =
    q === "" || kind !== null
      ? []
      : PAGES.filter(([p]) => pageShown(p, store.server) && plain(titleOf(p)).includes(q)).slice(0, 4)
  const none = found.chats.length + found.rooms.length + found.messages.length + pages.length === 0
  const dir = directory(store)

  useEffect(() => {
    void eachFew(unloadedGroups(session.getState().store), (groupId) =>
      session
        .call("groups.get", { groupId: groupId as never })
        .then((view) => session.update((s) => applyGroupGet(s, view)))
        .catch(() => {}),
    )
  }, [session])

  const openPerson = (personId: string) =>
    void session.call("chats.open", { personId: personId as never }).then(
      (c) => go(conversationHref(c.id)),
      (e: Error) => toast(e.message),
    )
  const openMessage = (m: Message) => {
    go(conversationHref(m.conversationId))
    void revealMessage(m.id, "main")
  }
  const chatLine = (c: FoundChat) =>
    c._tag === "person" ? (
      <Line
        key={c.person.person.id}
        lead={<PersonAvatar person={c.person.person} size={PHOTO} dot={presenceOf(store, c.person)} />}
        onClick={() => openPerson(c.person.person.id)}
      >
        <span dir="auto" className="truncate text-body">
          <Hits text={shownName(c.person.person)} query={query} />
        </span>
      </Line>
    ) : c._tag === "channel" ? (
      <Line
        key={c.row.channel.id}
        lead={<ChannelAvatar channel={c.row.channel} size={PHOTO} />}
        onClick={() => go(channelHref(c.row.channel.id))}
      >
        <span dir="auto" className="truncate text-body">
          <Hits text={c.row.channel.name} query={query} />
        </span>
        <span className="text-meta text-muted">{t("channel.one")}</span>
      </Line>
    ) : (
      rowLine(c.row)
    )
  const rowLine = (row: HomeRow) => (
    <Line key={homeRowKey(row)} lead={<RowPhoto row={row} now={now} size={PHOTO} />} onClick={() => go(hrefOf(row))}>
      <span dir="auto" className="truncate text-body">
        <Hits text={homeRowTitle(row)} query={query} />
      </span>
    </Line>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="group"
        aria-label={t("list.show")}
        className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto px-3 pb-1"
        style={{ scrollbarWidth: "none" }}
      >
        {FIND_KINDS.map((k) => (
          <Chip
            key={k}
            label={t(k === "people" || k === "groups" ? `listKind.${k}` : `find.${k}`)}
            on={kind === k}
            onClick={() => setUi({ find: { query, kind: kind === k ? null : k } })}
          />
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-3" role="region" aria-label={t("search.results")}>
        <KeepLive />
        {q === "" ? (
          <>
            {last.length === 0 ? null : (
              <Part
                title={t("find.last")}
                end={
                  <Button
                    variant="ghost"
                    className="-me-3 text-accent-text"
                    onClick={() => setUi({ lastSearches: [] })}
                  >
                    {t("find.clearLast")}
                  </Button>
                }
              >
                {last.map((x) => (
                  <Line
                    key={x}
                    lead={<Icon name="clock" size={22} className="text-ink-2" />}
                    onClick={() => setFind(x)}
                  >
                    <span dir="auto" className="truncate text-body">
                      {x}
                    </span>
                  </Line>
                ))}
              </Part>
            )}
            {store.home.length === 0 ? null : (
              <Part title={t("find.recent")}>
                {[...store.home]
                  .sort((a, b) => homeRowActivity(b) - homeRowActivity(a))
                  .slice(0, 6)
                  .map(rowLine)}
              </Part>
            )}
          </>
        ) : none ? (
          <div role="status" className="flex flex-auto flex-col">
            <Empty
              icon="search"
              title={t("find.nothing", { query: query.trim() })}
              text={t("find.nothingText")}
              action={
                <Button variant="main" onClick={() => setFind("")}>
                  {t("find.clear")}
                </Button>
              }
            />
          </div>
        ) : (
          <>
            {found.chats.length === 0 ? null : <Part title={t("find.chats")}>{found.chats.map(chatLine)}</Part>}
            {found.rooms.length === 0 ? null : (
              <Part title={t("find.rooms")}>
                {found.rooms.map((r) => (
                  <Line
                    key={r.room.id}
                    lead={
                      <span className="flex w-10 justify-center text-ink-2">
                        <RoomGlyph icon={r.room.icon} kind={r.room.kind} size={22} />
                      </span>
                    }
                    onClick={() => go(roomHref(r.groupId, r.room.id))}
                  >
                    <span dir="auto" className="truncate text-body">
                      <Hits text={r.room.name} query={query} />
                      <span className="text-muted">{` · ${r.group}`}</span>
                    </span>
                  </Line>
                ))}
              </Part>
            )}
            {found.messages.length === 0 ? null : (
              <Part title={t("find.messages")} note={t("find.local")}>
                {found.messages.map((m) => {
                  const who = whoOf(dir, m.authorId)
                  const place = placeOf(store, m.conversationId).name
                  return (
                    <Line key={m.id} lead={<WhoAvatar who={who} size={PHOTO} />} onClick={() => openMessage(m)}>
                      <span className="flex min-w-0 items-baseline gap-2">
                        <span dir="auto" className="min-w-0 flex-1 truncate text-sub font-semibold">
                          {who.name}
                          {place && place !== who.name ? (
                            <span className="font-normal text-muted">{` · ${place}`}</span>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-meta text-muted">{rowTime(m.createdAt, now)}</span>
                      </span>
                      <span dir="auto" className="line-clamp-2 text-sub wrap-anywhere text-ink-2">
                        <Hits text={snippet(messageText(m), query)} query={query} />
                      </span>
                    </Line>
                  )
                })}
              </Part>
            )}
            {pages.length === 0 ? null : (
              <Part title={t("find.settings")}>
                {pages.map(([p, icon]) => (
                  <Line
                    key={p}
                    lead={
                      <span className="flex w-10 justify-center text-ink-2">
                        <Icon name={icon} size={22} />
                      </span>
                    }
                    onClick={() => go(settingsHref(p))}
                  >
                    <span className="truncate text-body">
                      <Hits text={titleOf(p)} query={query} />
                    </span>
                  </Line>
                ))}
              </Part>
            )}
          </>
        )}
      </div>
    </div>
  )
}

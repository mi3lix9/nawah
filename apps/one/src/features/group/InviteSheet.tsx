// Getting people into a Group: adding those I know, a link for anyone else, and a Bot.
import {
  botDot,
  botHome,
  can,
  type GroupView,
  isCapped,
  isHomeGroup,
  isWorkspace,
  joinPowers,
  keepMembers,
  knownMembers,
  mayJoin,
  memberOf,
  modesHere,
  powersOf,
  sameId,
  setRoles,
  shownName,
} from "@nawah/client"
import { type Bot, MAX_ADD_PEOPLE, type PersonWithStatus } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openNewBot, openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Empty, Row, RowGroup, SearchPill, Section, Sheet, useToast } from "../../ui/index.ts"
import { Powers } from "../bot/Powers.tsx"
import { recentPeople } from "../new/recent.ts"
import { loadContactsList } from "../privacy/actions.ts"
import { BotAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { useColleagues } from "../shell/home.ts"
import { reloadGroup } from "./data.ts"
import { InviteCard } from "./InviteCard.tsx"
import { usePeopleSearch } from "./usePeopleSearch.ts"

type Page = "people" | "link" | "bots"
const TITLES = { people: "gs.addPeople", link: "gs.invite", bots: "gs.addBot" } as const

export const InviteSheet = ({
  view,
  open,
  first: asked,
  onClose,
}: {
  view: GroupView
  open: boolean
  /** Straight to this page. */
  first: Page | null
  onClose: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const invites = can(view.myPermissions, "CreateInvites")
  // Everyone in a company is in its main Group: new people come with a link.
  const first: Page = asked ?? (!invites ? "bots" : isHomeGroup(store, view.group.id) ? "link" : "people")
  const [page, setPage] = useState<Page>(first)
  const [picked, setPicked] = useState<ReadonlyArray<PersonWithStatus>>([])
  /** Who can only join with a link. */
  const [left, setLeft] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [bot, setBot] = useState<Bot | null>(null)
  const [busy, setBusy] = useState(false)
  const title =
    page === "bots" && bot
      ? t("gets.addTitle", { bot: iso(bot.displayName), group: iso(view.group.name) })
      : t(TITLES[page])
  const add = () => {
    setBusy(true)
    session
      .call("groups.addPeople", { groupId: view.group.id, personIds: picked.map((p) => p.person.id) })
      .then(
        ({ added, skipped }) => {
          void reloadGroup(session, view.group.id)
          if (added.length > 0) toast(t("gs.addedPeople", { count: added.length }))
          setLeft(picked.filter((p) => skipped.includes(p.person.id)))
          setPicked([])
          if (added.length + skipped.length === 0) toast(t("gs.alreadyIn"))
          if (skipped.length === 0) onClose()
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={title}
      title={title}
      {...(bot ? { onBack: () => setBot(null) } : page === first ? {} : { onBack: () => setPage(first) })}
      className="md:max-w-105"
      foot={
        page === "people" && picked.length > 0 ? (
          <Button variant="main" wide busy={busy} onClick={add}>
            {t("gs.addToGroup", { count: picked.length })}
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-2 px-3 pb-4">
        {page === "link" ? (
          <InviteCard groupId={view.group.id} sheet />
        ) : page === "bots" ? (
          <Bots view={view} close={onClose} picked={bot} pick={setBot} />
        ) : left.length > 0 ? (
          <Empty
            icon="link"
            alert
            title={t("gs.couldNotAdd", {
              count: left.length,
              names: iso(shownName(left[0]!.person)),
            })}
            text={
              <>
                {left.length > 1 ? (
                  <span className="block pb-2 font-semibold text-ink">
                    {left.map((p) => iso(shownName(p.person))).join(" · ")}
                  </span>
                ) : null}
                {t("gs.couldNotAddWhy")}
              </>
            }
            action={
              <Button variant="main" onClick={() => setPage("link")}>
                {t("gs.sendInvite")}
              </Button>
            }
          />
        ) : (
          <People
            view={view}
            picked={picked}
            onPick={setPicked}
            go={setPage}
            bots={can(view.myPermissions, "AddBots")}
          />
        )}
      </div>
    </Sheet>
  )
}

const People = ({
  view,
  picked,
  onPick,
  go,
  bots,
}: {
  view: GroupView
  picked: ReadonlyArray<PersonWithStatus>
  onPick: (people: ReadonlyArray<PersonWithStatus>) => void
  go: (page: Page) => void
  bots: boolean
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const { find, search, found, asked } = usePeopleSearch()
  useEffect(() => void loadContactsList(session).catch(() => {}), [session])
  const inside = new Set<string>(knownMembers(store, view.group.id).map((m) => m.memberId))
  // A capped Group's list doesn't have everyone: the server says who of those found is in it.
  const ask = asked && isCapped(view) ? find.trim() : ""
  useEffect(() => {
    if (ask === "") return
    const groupId = view.group.id
    const timer = setTimeout(
      () =>
        session.call("groups.memberPage", { groupId, query: ask, after: null, limit: 100 }).then(
          (p) => session.update((s) => keepMembers(s, groupId, p.members)),
          () => {},
        ),
      200,
    )
    return () => clearTimeout(timer)
  }, [session, ask, view.group.id])
  const isPicked = (p: PersonWithStatus) => picked.some((x) => x.person.id === p.person.id)
  const known = [...picked, ...recentPeople(store, 20), ...store.contacts, ...useColleagues()]
  const people = (asked ? found : known).filter(
    (p, i, all) => !sameId(p.person.id, store.me?.person.id) && all.findIndex((x) => x.person.id === p.person.id) === i,
  )
  const full = picked.length >= MAX_ADD_PEOPLE
  return (
    <>
      <SearchPill label={t("gs.findPeople")} value={find} onChange={search} />
      {asked ? null : (
        <RowGroup className="bg-field">
          <Row
            icon="link"
            label={t("gs.sendInvite")}
            sub={t(isWorkspace(store) && !isHomeGroup(store, view.group.id) ? "gs.linkRowSubCompany" : "gs.linkRowSub")}
            onClick={() => go("link")}
          />
          {bots ? <Row icon="bot" label={t("gs.addBot")} onClick={() => go("bots")} /> : null}
        </RowGroup>
      )}
      {people.length === 0 ? (
        <Empty
          title={t("gs.nobody")}
          text={t(asked ? "gs.nobodyLink" : "gs.noKnown")}
          {...(asked ? { action: <Button onClick={() => go("link")}>{t("gs.sendInvite")}</Button> } : {})}
        />
      ) : (
        <Section
          title={t(asked ? "gs.people" : "gs.contacts")}
          {...(full ? { hint: t("gs.atMost", { count: MAX_ADD_PEOPLE }) } : {})}
        >
          <RowGroup label={t("gs.people")} className="bg-field">
            {people.map((p) => {
              const said = {
                lead: <PersonAvatar person={p.person} size={40} />,
                label: <bdi>{shownName(p.person)}</bdi>,
                sub: iso(`@${p.person.handle}`),
              }
              return inside.has(p.person.id) || (full && !isPicked(p)) ? (
                <Row key={p.person.id} {...said} value={inside.has(p.person.id) ? t("gs.inGroup") : ""} />
              ) : (
                <Row
                  key={p.person.id}
                  {...said}
                  check={isPicked(p)}
                  onToggle={(on) => onPick(on ? [...picked, p] : picked.filter((x) => x.person.id !== p.person.id))}
                />
              )
            })}
          </RowGroup>
        </Section>
      )}
    </>
  )
}

/** What it gets here and on my computer, before it joins. */
const JoinCheck = ({ view, bot, add }: { view: GroupView; bot: Bot; add: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const groupId = view.group.id
  useEffect(() => {
    if (session.getState().store.roles[groupId]) return
    session.call("roles.list", { groupId }).then(
      (roles) => session.update((s) => setRoles(s, groupId, roles)),
      () => {},
    )
  }, [session, groupId])
  const computer = botHome(store, bot).computer
  return (
    <div data-join-check="" className="flex flex-col gap-4 px-1 pb-2">
      <div className="flex items-center gap-3">
        <BotAvatar bot={bot} size={52} />
        <p dir="auto" className="m-0 min-w-0 text-name font-semibold wrap-anywhere">
          {bot.displayName}
        </p>
      </div>
      <Powers title={t("gets.group", { group: iso(view.group.name) })} powers={joinPowers(store, bot, groupId)} />
      <Powers
        title={computer ? t("gets.computer", { computer: iso(computer) }) : t("gets.computerAny")}
        powers={powersOf(bot, modesHere(store, bot, null).mine)}
      />
      <Button variant="main" wide onClick={add}>
        {t("gs.add")}
      </Button>
    </div>
  )
}

const Bots = ({
  view,
  close,
  picked,
  pick,
}: {
  view: GroupView
  close: () => void
  /** The Bot to look at before it is added. */
  picked: Bot | null
  pick: (bot: Bot) => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const add = ({ id: botId, displayName: name }: Bot) => {
    close()
    session.call("groups.addBot", { groupId, botId: botId as never }).then(
      () => {
        toast(t("addBot.joined", { name }))
        return reloadGroup(session, groupId)
      },
      (e: Error) => toast(e.message),
    )
  }
  if (picked) return <JoinCheck view={view} bot={picked} add={() => add(picked)} />
  return (
    <Section hint={t("gs.addBotLead")}>
      <RowGroup className="bg-field">
        {store.bots.length === 0 ? <p className="m-0 p-3 text-sub text-muted">{t("addBot.none")}</p> : null}
        {store.bots.map((b) => {
          const here = memberOf(store, groupId, b.bot.id) !== undefined
          const may = mayJoin(b.bot, groupId)
          return (
            <Row
              key={b.bot.id}
              lead={<BotAvatar bot={b.bot} size={40} dot={botDot(store, b)} />}
              label={<bdi>{b.bot.displayName}</bdi>}
              {...(here || may ? {} : { sub: t(b.bot.kind === "me" ? "addBot.onlyMe" : "addBot.oneGroup") })}
              value={here ? t("gs.inGroup") : ""}
              {...(here
                ? {}
                : {
                    end: may ? (
                      <Button
                        variant="main"
                        aria-label={`${t("gs.add")}: ${b.bot.displayName}`}
                        onClick={() => pick(b.bot)}
                      >
                        {t("gs.add")}
                      </Button>
                    ) : (
                      <Button
                        aria-label={`${b.bot.displayName}: ${t("bot.kind")}`}
                        onClick={() => openSheet({ _tag: "BotSettings", botId: b.bot.id, tab: "general" })}
                      >
                        {t("gs.change")}
                      </Button>
                    ),
                  })}
            />
          )
        })}
        {store.myServer.canCreateBots ? (
          <Row icon="plus" tone="accent" label={t("gs.newBot")} onClick={() => openNewBot(groupId)} />
        ) : null}
      </RowGroup>
    </Section>
  )
}

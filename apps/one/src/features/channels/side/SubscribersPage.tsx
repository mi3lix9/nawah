import type { Channel, ChannelSubscriber } from "@nawah/contracts"
import { useEffect, useMemo, useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import {
  BotTag,
  Button,
  Confirm,
  Failed,
  IconButton,
  Menu,
  type MenuItem,
  Row,
  RowGroup,
  SearchPill,
  Section,
  SkeletonRows,
  useToast,
} from "../../../ui/index.ts"
import { usePersonActions } from "../../contacts/actions.ts"
import { openSheet } from "../../../app/ui.ts"
import { BotAvatar, PersonAvatar } from "../../shell/avatars.tsx"
import { shownName, withPeople } from "@nawah/client"
import { SidePage } from "../SidePage.tsx"

const PAGE = 100
type List = ReadonlyArray<ChannelSubscriber>

const nameOf = (x: ChannelSubscriber) => (x.person ? shownName(x.person.person) : (x.bot?.bot.displayName ?? ""))

/** Every subscriber, a hundred at a time; admins come first. */
export const useSubscribers = (channelId: string) => {
  const session = useSession()
  const [list, setList] = useState<List | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [more, setMore] = useState(false)
  const load = (from: List) => {
    setState("loading")
    const last = from.filter((x) => x.role === "subscriber").at(-1)
    return session
      .call("channels.subscribers", { channelId: channelId as never, before: last?.joinedAt ?? null, limit: PAGE })
      .then(
        (page) => {
          const have = new Set(from.map((x) => x.memberId as string))
          const next = page.filter((x) => !have.has(x.memberId))
          // Their profiles open from here, and may be known from nowhere else.
          session.update((s) =>
            withPeople(
              s,
              next.flatMap((x) => (x.person ? [x.person] : [])),
            ),
          )
          setList([...from, ...next])
          setMore(page.length >= PAGE && next.length > 0)
          setState("ready")
        },
        () => setState("failed"),
      )
  }
  useEffect(() => {
    void load([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId])
  return { list, state, more, again: () => load([]), next: () => load(list ?? []) }
}

export const SubscribersPage = ({ channel, owner }: { channel: Channel; owner: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const { list, state, more, again, next } = useSubscribers(channel.id)
  const [query, setQuery] = useState("")
  const [removing, setRemoving] = useState<ChannelSubscriber | null>(null)
  const q = query.trim().toLowerCase()
  const shown = useMemo(() => (list ?? []).filter((x) => nameOf(x).toLowerCase().includes(q)), [list, q])
  const admins = shown.filter((x) => x.role !== "subscriber")
  const rest = shown.filter((x) => x.role === "subscriber")
  const run = (work: Promise<unknown>, done: string) =>
    void work.then(
      () => {
        toast(done)
        return again()
      },
      (e: Error) => toast(e.message),
    )
  const remove = (x: ChannelSubscriber, done = t("ch.removed"), newLink = false) =>
    run(
      session
        .call("channels.remove", { channelId: channel.id, memberId: x.memberId })
        .then(() => (newLink ? session.call("channels.resetInvite", { channelId: channel.id }) : undefined)),
      done,
    )
  /** Only Bots that work everywhere can write in a Channel. */
  const bots = store.bots.filter((b) => b.bot.kind === "everywhere" && b.bot.ownerId === store.me?.person.id)

  const line = (x: ChannelSubscriber) => (
    <Line
      key={x.memberId}
      x={x}
      owner={owner}
      onRole={(role) =>
        run(
          session.call("channels.setRole", { channelId: channel.id, memberId: x.memberId, role }),
          t(role === "admin" ? "ch.nowAdmin" : "ch.notAdmin"),
        )
      }
      onRemove={() => setRemoving(x)}
    />
  )
  return (
    <SidePage title={t("ch.subscribers")} deep>
      <SearchPill label={t("ch.searchTile")} value={query} onChange={setQuery} />
      <p className="m-0 px-3 text-meta text-muted">{t("ch.onlyAdmins")}</p>
      {list === null && state === "loading" ? <SkeletonRows rows={5} /> : null}
      {list === null && state === "failed" ? <Failed onRetry={() => void again()} /> : null}
      {list && shown.length === 0 ? (
        <p role="status" className="m-0 px-3 py-6 text-center text-sub text-muted">
          {t("ch.noMatch")}
        </p>
      ) : null}
      {admins.length ? (
        <Section title={t("ch.admins")}>
          <RowGroup>{admins.map(line)}</RowGroup>
        </Section>
      ) : null}
      {rest.length ? (
        <Section title={t("ch.subscribers")}>
          <RowGroup>{rest.map(line)}</RowGroup>
        </Section>
      ) : null}
      {more ? (
        <div className="flex justify-center">
          <Button busy={state === "loading"} onClick={() => void next()}>
            {t("ch.moreSubs")}
          </Button>
        </div>
      ) : null}
      {/* Not among what a search found. */}
      {owner && list && bots.length && query.trim() === "" ? (
        <RowGroup>
          {bots.map(({ bot }) => {
            const here = list.find((x) => (x.memberId as string) === bot.id)
            return (
              <Row
                key={bot.id}
                icon="bot"
                label={t("ch.botMay", { name: iso(bot.displayName) })}
                sub={t("ch.botMaySub")}
                on={here !== undefined}
                onToggle={(on) =>
                  on
                    ? run(session.call("channels.addBot", { channelId: channel.id, botId: bot.id }), t("ch.nowAdmin"))
                    : here && remove(here, t("ch.notAdmin"))
                }
              />
            )
          })}
        </RowGroup>
      ) : null}
      <Confirm
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t("ch.removeTitle", { name: iso(removing ? nameOf(removing) : "") })}
        text={t(channel.visibility === "private" ? "ch.removePrivate" : "ch.removeText")}
        action={t("ch.remove")}
        icon="minus"
        {...(channel.visibility === "private"
          ? {
              also: {
                label: t("ch.removeNewLink"),
                onPick: () => removing && remove(removing, t("ch.newLinkDone"), true),
              },
            }
          : {})}
        onConfirm={() => removing && remove(removing)}
      />
    </SidePage>
  )
}

const Line = ({
  x,
  owner,
  onRole,
  onRemove,
}: {
  x: ChannelSubscriber
  owner: boolean
  onRole: (role: "admin" | "subscriber") => void
  onRemove: () => void
}) => {
  const { store } = useSessionState()
  const people = usePersonActions()
  const me = (x.memberId as string) === store.me?.person.id
  const admin = x.role === "admin"
  // An admin may remove subscribers; only the owner touches other admins.
  const items: ReadonlyArray<MenuItem> = [
    ...(owner && x.person
      ? [
          {
            value: admin ? "demote" : "promote",
            label: t(admin ? "channel.makeSubscriber" : "channel.makeAdmin"),
            icon: admin ? ("shieldOff" as const) : ("shieldCheck" as const),
          },
        ]
      : []),
    ...(x.person ? [{ value: "message", label: t("ch.message"), icon: "chat" as const }] : []),
    ...(owner || !admin
      ? [{ value: "remove", label: t("ch.remove"), icon: "ban" as const, danger: true, separated: true }]
      : []),
  ]
  const name = nameOf(x)
  const label = t("ch.roleMenu", { name: iso(name) })
  return (
    <Row
      lead={
        x.person ? (
          <PersonAvatar person={x.person.person} size={36} />
        ) : x.bot ? (
          <BotAvatar bot={x.bot.bot} size={36} />
        ) : null
      }
      label={<bdi>{name}</bdi>}
      tag={x.bot ? <BotTag /> : null}
      value={x.role === "subscriber" ? "" : t(`channel.role.${x.role}`)}
      flat
      onClick={() => openSheet({ _tag: "Profile", id: x.memberId })}
      end={
        me || x.role === "owner" || items.length === 0 ? null : (
          <Menu
            label={label}
            items={items}
            onPick={(v) =>
              v === "remove"
                ? onRemove()
                : v === "message"
                  ? void people.message(x.memberId)
                  : onRole(v === "promote" ? "admin" : "subscriber")
            }
            trigger={<IconButton label={label} icon="more" />}
          />
        )
      }
    />
  )
}

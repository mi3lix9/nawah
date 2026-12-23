// The People tab of a workspace, in place of Contacts: everyone in its Group, who is online first, then its Bots. A
// tap opens the chat; right click or a long press has Profile. Nobody is added or removed by hand.
import {
  botDot,
  botStateFor,
  botStateWords,
  can,
  homeGroup,
  mayOpenBotChat,
  presenceOf,
  sameId,
  shownName,
  statusWords,
  workspacePeople,
} from "@nawah/client"
import type { BotWithStatus, PersonWithStatus } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotBadge, ContextMenu, IconButton, useToast } from "../../ui/index.ts"
import { SearchField } from "../../ui/SearchField.tsx"
import { RoleTag } from "../group/GroupSettings.tsx"
import { BotAvatar, PersonAvatar, useRowAvatar } from "./avatars.tsx"
import { TAB_CLEARANCE } from "./FloatingTabs.tsx"
import { useGroupMembers, useHomeGroup } from "./home.ts"
import { TabHeader } from "./TabHeader.tsx"

const MemberRow = ({
  id,
  name,
  avatar,
  tag,
  sub,
  chat,
}: {
  id: string
  name: string
  avatar: ReactNode
  tag?: ReactNode
  sub: string
  /** Opens the chat; null (me, or a Bot I may not chat with): a tap opens the profile. */
  chat: (() => Promise<{ readonly id: string }>) | null
}) => {
  const toast = useToast()
  const profile = () => openSheet({ _tag: "Profile", id })
  const message = () =>
    chat
      ? void chat().then(
          (c) => navigate(conversationHref(c.id)),
          (e: Error) => toast(e.message),
        )
      : profile()
  return (
    <li>
      <ContextMenu
        label={t("ctx.member")}
        className="ctx-target outline-none"
        items={[
          ...(chat ? [{ value: "message", label: t("contacts.message"), icon: "chat" as const }] : []),
          { value: "profile", label: t("mySettings.profile"), icon: "user" },
        ]}
        onPick={(v) => (v === "message" ? message() : profile())}
      >
        <button
          type="button"
          aria-label={name}
          onClick={message}
          className="side-row mx-2 flex w-[calc(100%-1rem)] items-center gap-3 rounded-lg px-2 py-1.5 text-start"
        >
          {avatar}
          <span className="min-w-0 flex-1 leading-tight">
            <span className="flex items-center gap-1.5">
              <span dir="auto" className="row-title truncate text-sm font-semibold">
                {name}
              </span>
              {tag}
            </span>
            <span dir="auto" className="row-sub block truncate text-xs text-[var(--muted)]">
              {sub}
            </span>
          </span>
        </button>
      </ContextMenu>
    </li>
  )
}

/** A person of the workspace: presence, role (owner and admins) and status. */
export const PersonRow = ({ p }: { p: PersonWithStatus }) => {
  const session = useSession()
  const { store } = useSessionState()
  const me = sameId(p.person.id, store.me?.person.id)
  const role = homeGroup(store)?.members.find((m) => sameId(m.memberId, p.person.id))?.role
  return (
    <MemberRow
      id={p.person.id}
      name={me ? `${shownName(p.person)} (${t("home.you")})` : shownName(p.person)}
      avatar={<PersonAvatar person={p.person} size={useRowAvatar()} dot={presenceOf(store, p)} />}
      tag={role === "member" ? null : <RoleTag role={role} />}
      sub={statusWords(store, p, Date.now())}
      chat={me ? null : () => session.call("chats.open", { personId: p.person.id })}
    />
  )
}

export const BotRow = ({ b }: { b: BotWithStatus }) => {
  const session = useSession()
  const { store } = useSessionState()
  const status = botStateFor(store, b.bot.id) ?? b.status
  return (
    <MemberRow
      id={b.bot.id}
      name={b.bot.displayName}
      avatar={<BotAvatar bot={b.bot} size={useRowAvatar()} dot={botDot(store, b)} />}
      tag={<BotBadge />}
      sub={botStateWords(status.state, status.detail)}
      chat={
        mayOpenBotChat(b.bot, store.me?.person.id) ? () => session.call("bots.openChat", { botId: b.bot.id }) : null
      }
    />
  )
}

const Section = ({ title, rows }: { title: string; rows: ReadonlyArray<ReactNode> }) =>
  rows.length === 0 ? null : (
    <section aria-label={title}>
      <h3 className="px-4 pt-3 pb-1 text-xs font-medium text-[var(--muted)]">{`${title} · ${rows.length}`}</h3>
      <ul className="flex flex-col gap-px">{rows}</ul>
    </section>
  )

export const PeopleList = () => {
  const { store } = useSessionState()
  const mobile = useMobile()
  const view = useHomeGroup()
  const members = useGroupMembers(view)
  const [query, setQuery] = useState("")
  const shown = members ? workspacePeople(store, members, query) : null
  const invite =
    view && can(view.myPermissions, "CreateInvites") ? (
      <IconButton
        label={t("group.invite")}
        icon="userPlus"
        size={mobile ? 22 : 18}
        className={mobile ? "-me-2 h-11 w-11 rounded-full text-[var(--ink)]" : "h-9 w-9 shrink-0"}
        onClick={() => openSheet({ _tag: "AddMembers", groupId: view.group.id })}
      />
    ) : null
  const search = (
    <SearchField
      label={t("ws.findPeople")}
      value={query}
      onChange={setQuery}
      className={mobile ? "h-12 gap-3 ps-4 pe-2" : "min-w-0 flex-1"}
    />
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {mobile ? (
        <TabHeader title={t("tabs.people")} action={invite}>
          {search}
        </TabHeader>
      ) : (
        <header className="list-head flex h-14 shrink-0 items-center gap-2 px-3">
          <div className="flex min-w-0 flex-1">{search}</div>
          {invite}
        </header>
      )}
      <nav
        aria-label={t("tabs.people")}
        className="min-h-0 flex-1 overflow-y-auto pb-2"
        {...(process.env.ONE_PLATFORM === "android" ? { style: { paddingBottom: TAB_CLEARANCE } } : {})}
      >
        {shown === null ? (
          <p role="status" className="px-6 py-10 text-center text-sm text-[var(--muted)]">
            {t("common.loading")}
          </p>
        ) : shown.online.length + shown.rest.length + shown.bots.length === 0 ? (
          <p role="status" className="px-6 py-10 text-center text-sm text-[var(--muted)]">
            {t("noMembersMatch", { query })}
          </p>
        ) : (
          <>
            <Section
              title={t("contacts.onlineNow")}
              rows={shown.online.map((p) => (
                <PersonRow key={p.person.id} p={p} />
              ))}
            />
            <Section
              title={t("tabs.people")}
              rows={shown.rest.map((p) => (
                <PersonRow key={p.person.id} p={p} />
              ))}
            />
            <Section
              title={t("bots")}
              rows={shown.bots.map((b) => (
                <BotRow key={b.bot.id} b={b} />
              ))}
            />
          </>
        )}
      </nav>
    </div>
  )
}

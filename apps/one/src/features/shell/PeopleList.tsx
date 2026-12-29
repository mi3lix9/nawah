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
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotBadge, ContextMenu, Failed, IconButton, useToast, SearchPill, KeepLive } from "../../ui/index.ts"
import { RoleTag } from "../group/RoleTag.tsx"
import { MyPhotoButton } from "../settings/AccountSheet.tsx"
import { BotAvatar, PersonAvatar, useRowAvatar } from "./avatars.tsx"
import { useGroupMembers, useHomeGroup } from "./home.ts"
import { useListTop } from "./listTop.ts"
import { rowLook } from "./rowLook.ts"
import { TabHeader } from "./TabHeader.tsx"
import { UnderTabs } from "./UnderTabs.tsx"

const MemberRow = ({
  id,
  name,
  me = false,
  avatar,
  tag,
  sub,
  chat,
}: {
  id: string
  name: string
  /** It is me: said beside the name. In one line with it Android cut the Arabic word off, with room for it. */
  me?: boolean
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
        className="outline-none"
        items={[
          ...(chat ? [{ value: "message", label: t("contacts.message"), icon: "chat" as const }] : []),
          { value: "profile", label: t("mySettings.profile"), icon: "user" },
        ]}
        onPick={(v) => (v === "message" ? message() : profile())}
      >
        <button type="button" onClick={message} className={rowLook}>
          {avatar}
          <span className="min-w-0 flex-1 leading-tight">
            <span className="flex items-center gap-1.5">
              <span dir="auto" className="truncate text-name font-medium">
                {name}
              </span>
              {me ? <span className="shrink-0 text-name font-medium">{`(${t("home.you")})`}</span> : null}
              {tag}
            </span>
            <span dir="auto" className="block truncate text-sub text-muted">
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
      name={shownName(p.person)}
      me={me}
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
      <h3 className="m-0 px-4 pt-3 pb-1 text-meta font-semibold text-muted">{`${title} · ${rows.length}`}</h3>
      <ul className="m-0 flex list-none flex-col p-0">{rows}</ul>
    </section>
  )

export const PeopleList = () => {
  const top = useListTop("contacts")
  const session = useSession()
  const { store, chats } = useSessionState()
  const view = useHomeGroup()
  const { members, failed, retry } = useGroupMembers(view)
  const [query, setQuery] = useState("")
  const shown = members ? workspacePeople(store, members, query) : null
  const invite =
    view && can(view.myPermissions, "CreateInvites") ? (
      <IconButton
        label={t("group.invite")}
        icon="userPlus"
        className="-me-1 text-ink"
        onClick={() => openSheet({ _tag: "AddMembers", groupId: view.group.id })}
      />
    ) : null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabHeader title={t("tabs.people")} lead={<MyPhotoButton />} action={invite}>
        <SearchPill label={t("ws.findPeople")} value={query} onChange={setQuery} className="flex-1" />
      </TabHeader>
      <nav ref={top} aria-label={t("tabs.people")} className="min-h-0 flex-1 overflow-y-auto pb-2">
        <KeepLive />
        {shown === null && (failed || (!view && chats === "failed")) ? (
          <Failed title={t("gs.membersFailed")} onRetry={view ? retry : session.reload} />
        ) : shown === null ? (
          <p role="status" className="m-0 px-6 py-10 text-center text-sub text-muted">
            {t("common.loading")}
          </p>
        ) : shown.online.length + shown.rest.length + shown.bots.length === 0 ? (
          <p role="status" className="m-0 px-6 py-10 text-center text-sub text-muted">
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
        <UnderTabs />
      </nav>
    </div>
  )
}

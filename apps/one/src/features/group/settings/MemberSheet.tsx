// One Member: writing to them, their profile, their roles, and taking them out of the Group.
import { assignableRoles, can, type GroupView, rolesOfMember, sameId } from "@nawah/client"
import { One } from "one"
import { useState } from "react"
import { conversationHref, navigate } from "../../../app/nav.ts"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { cn, Icon, type IconName, press, Row, RowGroup, Section, Sheet, useToast } from "../../../ui/index.ts"
import { AskMember, type Asked, useCanAct } from "../MemberActions.tsx"
import { MemberFace, useMemberLine } from "../MemberFace.tsx"
import { type Member, memberItems, memberRows } from "../memberList.ts"
import { useMembers } from "../members.ts"
import { useRoleActions } from "../roleActions.ts"
import { RoleDot } from "../RoleDot.tsx"

const Tile = ({
  icon,
  label,
  main = false,
  onClick,
}: {
  icon: IconName
  label: string
  main?: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    className={cn(
      "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-control px-2 py-2 text-center text-meta font-semibold",
      main ? "bg-accent text-accent-ink" : "bg-field text-accent-text",
      press,
    )}
    onClick={onClick}
  >
    <Icon name={icon} size={20} />
    <span className="wrap-anywhere">{label}</span>
  </button>
)

export const MemberSheet = ({
  view,
  memberId,
  onClose,
}: {
  view: GroupView
  memberId: string | null
  onClose: () => void
}) => {
  const { store } = useSessionState()
  const { members } = useMembers(view)
  const [asked, setAsked] = useState<Asked | null>(null)
  const one =
    memberId === null || members === null
      ? undefined
      : memberRows(
          memberItems(
            store,
            {
              people: members.people.filter((p) => p.person.id === memberId),
              bots: members.bots.filter((b) => b.bot.id === memberId),
            },
            view.members,
            [],
          ),
        )[0]
  return (
    <>
      <Sheet
        open={one !== undefined}
        onCancel={onClose}
        label={one?.name ?? t("gs.member")}
        title={t(one?.kind === "bot" ? "gs.bot" : "gs.member")}
        className="md:max-w-105"
      >
        {one ? <Body view={view} m={one} close={onClose} ask={setAsked} /> : null}
      </Sheet>
      <AskMember groupId={view.group.id} asked={asked} onClose={() => setAsked(null)} />
    </>
  )
}

const Body = ({ view, m, close, ask }: { view: GroupView; m: Member; close: () => void; ask: (a: Asked) => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const line = useMemberLine()
  const groupId = view.group.id
  const act = useRoleActions(groupId)
  const may = useCanAct(groupId)
  const me = sameId(m.id, store.me?.person.id)
  const held = view.members.find((x) => x.memberId === m.id)
  const mine = m.kind === "bot" && sameId(m.b.bot.ownerId, store.me?.person.id)
  const giveable = assignableRoles(store, groupId)
  const has = held ? rolesOfMember(store, groupId, held) : []
  // What I can't give stays in the list when they have it: then it says so without a switch that does nothing.
  const fixed = has.filter((r) => !giveable.some((g) => g.id === r.id))
  const remove = may.remove(m.id)
  const ban = may.ban(m.id)
  const manages = can(view.myPermissions, "RemoveMembers") || can(view.myPermissions, "BanMembers")
  const message = () => {
    const chat =
      m.kind === "person"
        ? session.call("chats.open", { personId: m.p.person.id })
        : session.call("bots.openChat", { botId: m.b.bot.id })
    close()
    void chat.then(
      (c) => void navigate(conversationHref(c.id)),
      (e: Error) => toast(e.message),
    )
  }
  const askTo = (what: Asked["what"]) => {
    close()
    ask({ what, id: m.id, name: m.name })
  }
  return (
    <div className="flex flex-col gap-1 px-3 pb-4">
      <div className="flex flex-col items-center gap-1 pb-3 text-center">
        <MemberFace m={m} size={72} />
        <h3 dir="auto" className="m-0 pt-2 text-title leading-tight font-bold wrap-anywhere">
          {m.name}
        </h3>
        <p className="m-0 text-sub text-muted">
          <bdi dir="ltr">@{m.handle}</bdi>
          {` · ${line(m)}`}
        </p>
      </div>
      <div className="flex gap-2">
        {(m.kind === "person" ? !me : mine) ? (
          <Tile icon="chat" label={t("gs.message")} main onClick={message} />
        ) : null}
        <Tile icon="user" label={t("gs.profile")} onClick={() => (close(), openSheet({ _tag: "Profile", id: m.id }))} />
        <Tile
          icon="copy"
          label={t("gs.copyHandle")}
          onClick={() =>
            void One.Clipboard.setString(`@${m.handle}`).then(
              () => toast(t("gs.copied")),
              () => toast(t("copyFailed")),
            )
          }
        />
      </div>
      {giveable.length + fixed.length > 0 ? (
        <Section title={t("gs.roles")}>
          <RowGroup label={t("gs.roles")} className="bg-field">
            {fixed.map((r) => (
              <Row key={r.id} lead={<RoleDot role={r} />} label={<bdi>{r.name}</bdi>} />
            ))}
            {giveable.map((r) => (
              <Row
                key={r.id}
                lead={<RoleDot role={r} />}
                label={<bdi>{r.name}</bdi>}
                check={has.some((x) => x.id === r.id)}
                onToggle={(on) => void act.give(m.id, r, on)}
              />
            ))}
          </RowGroup>
        </Section>
      ) : can(view.myPermissions, "ManageRoles") ? (
        <p className="m-0 px-3 pt-3 text-meta text-muted">{t("gs.noRolesToGive")}</p>
      ) : null}
      {remove || ban ? (
        <Section>
          <RowGroup className="bg-field">
            {remove ? (
              <Row
                icon="userMinus"
                tone="danger"
                label={t("gs.removeMember")}
                {...(m.kind === "person" ? { sub: t("gs.removeSub") } : {})}
                onClick={() => askTo("remove")}
              />
            ) : null}
            {ban ? (
              <Row icon="ban" tone="danger" label={t("gs.ban")} sub={t("gs.banSub")} onClick={() => askTo("ban")} />
            ) : null}
          </RowGroup>
        </Section>
      ) : manages && !me ? (
        <p className="m-0 px-3 pt-3 text-meta text-muted">{t("gs.higher")}</p>
      ) : null}
    </div>
  )
}

// A Group's invite link: the code to point a phone at, the link to copy or send, when it ends and how many it lets in.
import { can, homeRowRef, homeRowTitle, isHomeGroup, isWorkspace } from "@nawah/client"
import type { Invite } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { One } from "one"
import { useState } from "react"
import { joinHref } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Choice,
  Confirm,
  Empty,
  Failed,
  Icon,
  Row,
  RowGroup,
  SearchPill,
  Section,
  Sheet,
  Skeleton,
  SkeletonRows,
  useToast,
} from "../../ui/index.ts"
import { GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { DAY, type InviteOptions, USUAL } from "./inviteRule.ts"
import { useInvites } from "./invites.ts"
import { appOrigin } from "./origin"
import { QrCode } from "./QrCode.tsx"
import { canShare, shareLink } from "./share"

const USES = { none: null, one: 1, ten: 10 } as const
type Uses = keyof typeof USES
const usesOf = (n: number | null): Uses => (n === null ? "none" : n === 1 ? "one" : "ten")
const daysOf = (i: Invite) => {
  const left = (i.expiresAt - Date.now()) / DAY
  return left <= 1 ? 1 : left <= 7 ? 7 : 30
}
const dateOf = (at: number) => new Intl.DateTimeFormat(intlTag(), { day: "numeric", month: "long" }).format(at)

/** `sheet`: on a sheet, where a card's ground is another one, and without the links others made. */
export const InviteCard = ({ groupId, sheet = false }: { groupId: string; sheet?: boolean }) => {
  const { store } = useSessionState()
  const toast = useToast()
  const makes = can(store.groups[groupId]?.myPermissions ?? [], "CreateInvites")
  const links = useInvites(groupId, makes)
  const { mine: invite, state } = links
  const [asking, setAsking] = useState<"days" | "uses" | "share" | null>(null)
  const [stopping, setStopping] = useState<Invite | null>(null)
  if (state === "failed") return <Failed title={t("gs.linkFailed")} onRetry={links.retry} />
  const url = invite ? `${appOrigin()}${joinHref(invite.code)}` : ""
  const card = sheet ? "bg-field" : ""
  const options: InviteOptions = invite
    ? { days: daysOf(invite), uses: invite.maxUses === null ? null : usesOf(invite.maxUses) === "one" ? 1 : 10 }
    : USUAL
  const copy = () =>
    void One.Clipboard.setString(url).then(
      () => toast(t("gs.linkCopied")),
      () => toast(t("copyFailed")),
    )
  const uses = usesOf(options.uses)
  return (
    <>
      {!makes ? (
        <>
          <p className="m-0 px-3 pb-1 text-sub text-ink-2">
            {t("gs.linksOnly", { flag: t("perm.flag.CreateInvites") })}
          </p>
          {state === "loading" ? (
            <RowGroup className={card}>
              <SkeletonRows rows={3} />
            </RowGroup>
          ) : links.others.length === 0 && !links.listFailed ? (
            <Empty icon="link" title={t("gs.noLinks")} />
          ) : null}
        </>
      ) : state === "stopped" ? (
        <RowGroup className={card}>
          <Empty
            icon="link"
            title={t("gs.linkStopped")}
            text={t("gs.stopText")}
            action={
              <Button variant="main" onClick={() => links.change(USUAL)}>
                {t("gs.newLink")}
              </Button>
            }
          />
        </RowGroup>
      ) : (
        <>
          <RowGroup className={card}>
            <div className="flex flex-col items-center gap-3 p-4">
              {invite && state === "ready" ? (
                <QrCode text={url} label={t("gs.qr")} />
              ) : (
                <Skeleton className="h-44 w-44" />
              )}
              <p
                dir="ltr"
                className="m-0 min-h-6 max-w-full text-center text-sub font-semibold wrap-anywhere text-ink select-text"
              >
                {invite && state === "ready" ? url : <span role="status">{t("gs.makingLink")}</span>}
              </p>
              <div className="flex w-full flex-wrap gap-2">
                <Button variant="main" className="flex-1" disabled={state !== "ready"} onClick={copy}>
                  <Icon name="copy" size={18} />
                  {t("gs.copy")}
                </Button>
                <Button className="flex-1" disabled={state !== "ready"} onClick={() => setAsking("share")}>
                  <Icon name="share" size={18} />
                  {t("gs.share")}
                </Button>
              </div>
            </div>
          </RowGroup>
          <p className="m-0 px-3 text-meta text-muted">
            {t(
              isHomeGroup(store, groupId)
                ? "gs.anyoneJoinsServer"
                : isWorkspace(store)
                  ? "gs.anyoneJoinsCompany"
                  : "gs.anyoneJoins",
            )}
          </p>
          <Section hint={t("gs.newLinkNote")}>
            <RowGroup className={card}>
              <Row
                icon="clock"
                label={invite ? t("gs.ends", { date: dateOf(invite.expiresAt) }) : t("gs.linkEnds")}
                value={t("gs.change")}
                disabled={state !== "ready"}
                onClick={() => setAsking("days")}
              />
              <Row
                icon="users"
                label={t("gs.uses")}
                value={t(uses === "none" ? "gs.usesNone" : uses === "one" ? "gs.uses1" : "gs.uses10")}
                disabled={state !== "ready"}
                onClick={() => setAsking("uses")}
              />
              {invite ? (
                <Row icon="stop" tone="danger" label={t("gs.stopThis")} onClick={() => setStopping(invite)} />
              ) : null}
            </RowGroup>
          </Section>
        </>
      )}
      {sheet ? null : <OtherLinks links={links} ask={setStopping} />}
      <Sheet
        open={asking === "days"}
        onCancel={() => setAsking(null)}
        label={t("gs.linkEnds")}
        title={t("gs.linkEnds")}
        className="md:max-w-90"
      >
        <div className="px-3 pb-4">
          <Choice
            className="bg-field"
            label={t("gs.linkEnds")}
            value={`${options.days}` as "1" | "7" | "30"}
            options={[
              { value: "1", label: t("gs.in1") },
              { value: "7", label: t("gs.in7") },
              { value: "30", label: t("gs.in30") },
            ]}
            onPick={(v) => {
              setAsking(null)
              links.change({ ...options, days: Number(v) as 1 | 7 | 30 })
            }}
          />
        </div>
      </Sheet>
      <Sheet
        open={asking === "uses"}
        onCancel={() => setAsking(null)}
        label={t("gs.uses")}
        title={t("gs.uses")}
        className="md:max-w-90"
      >
        <div className="px-3 pb-4">
          <Choice
            className="bg-field"
            label={t("gs.uses")}
            value={uses}
            options={[
              { value: "none", label: t("gs.usesNone") },
              { value: "one", label: t("gs.uses1") },
              { value: "ten", label: t("gs.uses10") },
            ]}
            onPick={(v) => {
              setAsking(null)
              links.change({ ...options, uses: USES[v] })
            }}
          />
        </div>
      </Sheet>
      <SendTo open={asking === "share"} url={url} groupId={groupId} onClose={() => setAsking(null)} />
      <Confirm
        open={stopping !== null}
        onClose={() => setStopping(null)}
        title={t("gs.stopTitle")}
        text={t("gs.stopText")}
        action={t("gs.stopDo")}
        onConfirm={() => stopping && void links.stop(stopping)}
      />
    </>
  )
}

/** The other links that work: who made each, until when, and how many came with it. */
const OtherLinks = ({ links, ask }: { links: ReturnType<typeof useInvites>; ask: (i: Invite) => void }) => {
  if (links.listFailed) return <Failed title={t("gs.linksFailed")} onRetry={links.retry} />
  if (links.others.length === 0) return null
  return (
    <Section title={t("gs.otherLinks")}>
      <RowGroup>
        {links.others.map((i) => {
          const name = links.isMine(i) ? t("gs.you") : iso(links.makerOf(i)?.displayName ?? t("gs.someone"))
          return (
            <Row
              key={i.code}
              icon="link"
              label={links.isMine(i) ? t("gs.madeByMe") : t("gs.madeBy", { name })}
              sub={
                <>
                  <span dir="ltr" className="block">
                    {`${appOrigin()}${joinHref(i.code)}`}
                  </span>
                  <span className="block">
                    {[
                      t("gs.ends", { date: dateOf(i.expiresAt) }),
                      i.uses === 0 ? t("gs.nobodyJoined") : t("gs.linkJoined", { count: i.uses }),
                      i.maxUses === null ? null : t("gs.linkFor", { count: i.maxUses }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </>
              }
              end={
                <Button aria-label={t("gs.stopLinkOf", { name })} onClick={() => ask(i)}>
                  {t("gs.stop")}
                </Button>
              }
            />
          )
        })}
        {links.more ? <Row tone="accent" label={t("gs.showMore")} onClick={links.more} /> : null}
      </RowGroup>
    </Section>
  )
}

const MAX = 30

/** The link as a message in one of my chats, or through another app. */
const SendTo = ({
  open,
  url,
  groupId,
  onClose,
}: {
  open: boolean
  url: string
  groupId: string
  onClose: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [find, setFind] = useState("")
  const q = find.trim().toLowerCase()
  const chats = store.home
    .filter((r) => (r.type === "conversation" ? r.conversation.kind === "chat" : r.singleRoomConversationId !== null))
    .filter((r) => homeRowRef(r).id !== groupId && homeRowTitle(r).toLowerCase().includes(q))
    .slice(0, MAX)
  const send = (conversationId: string, name: string) => {
    onClose()
    session
      .call("messages.send", {
        conversationId: conversationId as never,
        body: url,
        clientId: `invite-${Math.random().toString(36).slice(2, 12)}-${Date.now().toString(36)}`,
        threadRootId: null,
        alsoSentToRoom: false,
      })
      .then(
        () => toast(t("gs.sentTo", { name: iso(name) })),
        (e: Error) => toast(e.message),
      )
  }
  return (
    <Sheet open={open} onCancel={onClose} label={t("gs.sendTo")} title={t("gs.sendTo")} className="md:max-w-105">
      <div className="flex flex-col gap-2 px-3 pb-4">
        {canShare() ? (
          <RowGroup className="bg-field">
            <Row
              icon="share"
              label={t("gs.anotherApp")}
              onClick={() => {
                onClose()
                // Closing the system's sheet without sending is no failure.
                void shareLink(url).catch(() => {})
              }}
            />
          </RowGroup>
        ) : null}
        <SearchPill label={t("gs.findChat")} value={find} onChange={setFind} />
        {chats.length === 0 ? (
          <Empty icon="search" title={t("gs.nothing")} text={t("gs.tryAnother")} />
        ) : (
          <RowGroup className="bg-field">
            {chats.map((r) => {
              const name = homeRowTitle(r)
              const id = r.type === "group" ? r.singleRoomConversationId! : r.conversation.id
              const person = r.type === "conversation" ? r.members.people[0]?.person : undefined
              return (
                <Row
                  key={id}
                  lead={
                    r.type === "group" ? (
                      <GroupAvatar group={r.group} size={36} />
                    ) : person ? (
                      <PersonAvatar person={person} size={36} />
                    ) : null
                  }
                  label={<bdi>{name}</bdi>}
                  value={<span className="font-semibold text-accent-text">{t("gs.send")}</span>}
                  flat
                  onClick={() => send(id, name)}
                />
              )
            })}
          </RowGroup>
        )}
      </div>
    </Sheet>
  )
}

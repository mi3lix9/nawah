// A Group's invite link: the code to point a phone at, the link to copy or send, when it ends and how many it lets in.
import { homeRowRef, homeRowTitle, isWorkspace } from "@nawah/client"
import type { Invite } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { One } from "one"
import { useEffect, useState } from "react"
import { joinHref } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Choice,
  Empty,
  Failed,
  Icon,
  Row,
  RowGroup,
  SearchPill,
  Section,
  Sheet,
  Skeleton,
  useToast,
} from "../../ui/index.ts"
import { GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { inviteFor, type InviteOptions, USUAL } from "./invites.ts"
import { appOrigin } from "./origin"
import { QrCode } from "./QrCode.tsx"
import { canShare, shareLink } from "./share"

const USES = { none: null, one: 1, ten: 10 } as const
type Uses = keyof typeof USES

export const InviteCard = ({ groupId, plain = false }: { groupId: string; plain?: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [options, setOptions] = useState<InviteOptions>(USUAL)
  const [invite, setInvite] = useState<Invite | null>(null)
  const [failed, setFailed] = useState(false)
  const [asking, setAsking] = useState<"days" | "uses" | "share" | null>(null)
  const make = () => {
    let live = true
    setFailed(false)
    setInvite(null)
    inviteFor(session, groupId, options).then(
      (i) => live && setInvite(i),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }
  useEffect(make, [session, groupId, options])
  if (failed) return <Failed title={t("gs.linkFailed")} onRetry={make} />
  const url = invite ? `${appOrigin()}${joinHref(invite.code)}` : ""
  const card = plain ? "bg-field" : ""
  const copy = () =>
    void One.Clipboard.setString(url).then(
      () => toast(t("gs.linkCopied")),
      () => toast(t("copyFailed")),
    )
  const uses: Uses = options.uses === null ? "none" : options.uses === 1 ? "one" : "ten"
  return (
    <>
      <RowGroup className={card}>
        <div className="flex flex-col items-center gap-3 p-4">
          {invite ? <QrCode text={url} label={t("gs.qr")} /> : <Skeleton className="h-44 w-44" />}
          <p
            dir="ltr"
            className="m-0 min-h-6 max-w-full text-center text-sub font-semibold wrap-anywhere text-ink select-text"
          >
            {invite ? url : <span role="status">{t("gs.makingLink")}</span>}
          </p>
          <div className="flex w-full gap-2">
            <Button variant="main" className="flex-1" disabled={!invite} onClick={copy}>
              <Icon name="copy" size={18} />
              {t("gs.copy")}
            </Button>
            <Button className="flex-1" disabled={!invite} onClick={() => setAsking("share")}>
              <Icon name="share" size={18} />
              {t("gs.share")}
            </Button>
          </div>
        </div>
      </RowGroup>
      <p className="m-0 px-3 text-meta text-muted">
        {t(isWorkspace(store) ? "gs.anyoneJoinsServer" : "gs.anyoneJoins")}
      </p>
      <Section hint={t("gs.newLinkNote")}>
        <RowGroup className={card}>
          <Row
            icon="clock"
            label={
              invite
                ? t("gs.ends", {
                    date: new Intl.DateTimeFormat(intlTag(), { day: "numeric", month: "long" }).format(
                      invite.expiresAt,
                    ),
                  })
                : t("gs.linkEnds")
            }
            value={t("gs.change")}
            onClick={() => setAsking("days")}
          />
          <Row
            icon="users"
            label={t("gs.uses")}
            value={t(uses === "none" ? "gs.usesNone" : uses === "one" ? "gs.uses1" : "gs.uses10")}
            onClick={() => setAsking("uses")}
          />
        </RowGroup>
      </Section>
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
              setOptions({ ...options, days: Number(v) as 1 | 7 | 30 })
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
              setOptions({ ...options, uses: USES[v] })
            }}
          />
        </div>
      </Sheet>
      <SendTo open={asking === "share"} url={url} groupId={groupId} onClose={() => setAsking(null)} />
    </>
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

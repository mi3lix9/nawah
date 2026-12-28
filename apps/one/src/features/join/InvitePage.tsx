// What an invite opens, before and after signing in: the Group or Channel and one button, or why it can't be used.
import type { InviteFace, InviteKind, InviteProblem, InviteView } from "@nawah/client"
import type { ServerInfo } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { type ReactNode, useState } from "react"
import { iso, t } from "../../i18n.ts"
import { Button, Photo } from "../../ui/index.ts"
import { StartIcon, StartPage } from "../auth/StartPage.tsx"
import { PasteInvite } from "./PasteInvite.tsx"

/** `info` null: inside the app. */
interface Place {
  readonly info: ServerInfo | null
  readonly onBack?: () => void
}

export const OpeningInvite = (p: Place) => (
  <StartPage
    {...p}
    words
    art={<span aria-hidden="true" className="block h-24 w-24 rounded-sheet bg-control opacity-50" />}
    title={t("invite.opening")}
  />
)

const COUNT = { group: "invite.group", channel: "invite.channel" } as const
const JOIN = { group: "invite.joinGroup", channel: "invite.joinChannel", person: "invite.chat" } as const

export const InvitePage = ({
  kind,
  view: { name, color, image, count, about, by },
  posts = [],
  joined = false,
  busy = false,
  error = null,
  onJoin,
  onLeave,
  line,
  ...place
}: Place & {
  kind: InviteKind
  view: Omit<Extract<InviteView, { readonly _tag: "Works" }>, "_tag">
  /** A public Channel's newest Posts. */
  posts?: ReadonlyArray<{ readonly id: string; readonly body: string }>
  /** I am in it already: the button opens it. */
  joined?: boolean
  busy?: boolean
  error?: string | null
  onJoin: () => void
  onLeave?: () => void
  line?: ReactNode
}) => (
  <StartPage
    {...place}
    words
    language={place.info !== null}
    art={
      <Photo
        kind={kind === "person" ? "person" : "group"}
        name={name}
        color={color ?? colorFor(name)}
        src={image}
        size={96}
      />
    }
    title={name}
    sub={kind === "person" ? t("invite.person") : count === null ? undefined : t(COUNT[kind], { count })}
    under={
      by || about || posts.length > 0 ? (
        <div className="flex w-full flex-col gap-2 pt-1">
          {by ? (
            <div className="flex min-h-9 items-center justify-center gap-2 text-body font-medium">
              <Photo name={by.name} color={by.color ?? colorFor(by.name)} src={by.image} size={28} />
              <span className="min-w-0 wrap-anywhere">{t("invite.by", { name: iso(by.name) })}</span>
            </div>
          ) : null}
          {about ? (
            <p dir="auto" className="m-0 text-center text-body text-pretty wrap-anywhere text-ink-2">
              {about}
            </p>
          ) : null}
          {posts.map((p) => (
            <p key={p.id} className="m-0 rounded-control bg-field px-4 py-3 text-start text-sub wrap-anywhere text-ink">
              {/* Its own box: in one with padding the next line would show under the "…". */}
              <span dir="auto" className="line-clamp-2">
                {p.body}
              </span>
            </p>
          ))}
        </div>
      ) : null
    }
    acts={
      <>
        {error ? (
          <p role="alert" className="m-0 text-center text-sub font-medium text-danger">
            {error}
          </p>
        ) : null}
        <Button variant="main" wide busy={busy} onClick={onJoin}>
          {t(joined ? "channel.open" : JOIN[kind])}
        </Button>
        {onLeave ? (
          <Button wide onClick={onLeave}>
            {t("invite.notNow")}
          </Button>
        ) : null}
        {line}
      </>
    }
  />
)

/** Someone opened their own link: what it is for. */
export const MyInvite = ({ view, onLeave, ...place }: Place & { view: InviteFace; onLeave: () => void }) => (
  <StartPage
    {...place}
    words
    art={<Photo name={view.name} color={view.color ?? colorFor(view.name)} src={view.image} size={96} />}
    title={view.name}
    sub={t("invite.mine")}
    acts={
      <Button variant="main" wide onClick={onLeave}>
        {t("common.backToChats")}
      </Button>
    }
  />
)

const WHY = {
  unknown: ["invite.deadTitle", "invite.deadSub"],
  ended: ["invite.expiredTitle", "invite.expiredSub"],
  "used-up": ["invite.usedTitle", "invite.usedSub"],
  stopped: ["invite.stoppedTitle", "invite.stoppedSub"],
  banned: ["invite.bannedTitle", "invite.bannedSub"],
  channel: ["invite.channelTitle", "invite.channelSub"],
  person: ["invite.personTitle", "invite.personSub"],
} as const

/** An invite that can't be used: why, and the ways on. */
export const DeadInvite = ({
  kind,
  problem,
  onLeave,
  line,
  ...place
}: Place & { kind: InviteKind; problem: Exclude<InviteProblem, "other">; onLeave: () => void; line?: ReactNode }) => {
  const [pasting, setPasting] = useState(false)
  const [title, sub] = WHY[kind === "group" ? problem : kind]
  return (
    <>
      <StartPage
        {...place}
        words
        alert
        language={place.info !== null}
        art={<StartIcon name={problem === "banned" ? "ban" : "link"} warn />}
        title={t(title)}
        sub={t(sub)}
        acts={
          <>
            <Button variant="main" wide onClick={onLeave}>
              {t(place.info ? "invite.without" : "common.backToChats")}
            </Button>
            {problem === "banned" ? null : (
              <Button wide onClick={() => setPasting(true)}>
                {t("invite.another")}
              </Button>
            )}
            {line}
          </>
        }
      />
      {pasting ? <PasteInvite onClose={() => setPasting(false)} /> : null}
    </>
  )
}

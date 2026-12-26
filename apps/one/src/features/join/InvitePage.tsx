// What an invite opens, before and after signing in: the Group or Channel and one button, or why it can't be used.
import type { InviteKind, InviteProblem } from "@nawah/client"
import type { ServerInfo } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { t } from "../../i18n.ts"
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

export const InvitePage = ({
  kind,
  name,
  color,
  image,
  count,
  about,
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
  name: string
  color: string
  image: string | null
  count: number | null
  about: string | null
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
    art={<Photo kind="group" name={name} color={color} src={image} size={96} />}
    title={name}
    sub={count === null ? undefined : t(kind === "channel" ? "invite.channel" : "invite.group", { count })}
    under={
      about || posts.length > 0 ? (
        <div className="flex w-full flex-col gap-2 pt-1">
          {about ? (
            <p dir="auto" className="m-0 text-center text-body text-pretty wrap-anywhere text-ink-2">
              {about}
            </p>
          ) : null}
          {posts.map((p) => (
            <p
              key={p.id}
              dir="auto"
              className="m-0 line-clamp-2 rounded-control bg-bubble px-4 py-3 text-start text-sub wrap-anywhere text-bubble-ink"
            >
              {p.body}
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
          {t(joined ? "channel.open" : kind === "channel" ? "invite.joinChannel" : "invite.joinGroup")}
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

const WHY = {
  dead: ["invite.deadTitle", "invite.deadSub"],
  expired: ["invite.expiredTitle", "invite.expiredSub"],
  used: ["invite.usedTitle", "invite.usedSub"],
  banned: ["invite.bannedTitle", "invite.bannedSub"],
  channel: ["invite.channelTitle", "invite.channelSub"],
} as const

/** An invite that can't be used: why, and the ways on. */
export const DeadInvite = ({
  problem,
  onLeave,
  line,
  ...place
}: Place & { problem: Exclude<InviteProblem, "other"> | "channel"; onLeave: () => void; line?: ReactNode }) => {
  const [pasting, setPasting] = useState(false)
  const [title, sub] = WHY[problem]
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

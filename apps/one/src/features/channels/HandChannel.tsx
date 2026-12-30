// Who gets my Channel: in its side pane, and on the way to deleting my account.
import { shownName } from "@nawah/client"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { Empty, useToast } from "../../ui/index.ts"
import { HandPick } from "../group/settings/HandPick.tsx"
import { PersonAvatar } from "../shell/avatars.tsx"
import { useSubscribers } from "./side/SubscribersPage.tsx"
import { Lead } from "./SidePage.tsx"

export const HandChannel = ({ channelId, onDone }: { channelId: string; onDone: () => void }) => {
  const session = useSession()
  const toast = useToast()
  const [find, setFind] = useState("")
  const { list, state, more, again, next } = useSubscribers(channelId)
  const me = session.getState().store.me?.person.id
  const q = find.trim().replace(/^@/, "").toLowerCase()
  const heirs = (list ?? []).flatMap(({ person: p }) =>
    p &&
    p.person.id !== me &&
    [shownName(p.person), p.person.displayName, p.person.handle].some((x) => x.toLowerCase().includes(q))
      ? [{ id: p.person.id as string, name: shownName(p.person), face: <PersonAvatar person={p.person} size={36} /> }]
      : [],
  )
  return (
    <>
      <Lead>{t("ch.handoverLead")}</Lead>
      <HandPick
        find={find}
        onFind={setFind}
        heirs={heirs}
        loading={list === null}
        failed={state === "failed"}
        retry={() => void again()}
        more={more ? () => void next() : null}
        nobody={<Empty icon="users" title={t("ch.nobodyElse")} text={t("ch.nobodyElseText")} />}
        words={{ failed: t("ch.failed"), confirm: t("ch.handText") }}
        onHand={(heir) =>
          void session
            .call("channels.transferOwnership", { channelId: channelId as never, personId: heir.id as never })
            .then(
              () => {
                toast(t("ch.handed"))
                onDone()
              },
              (e: Error) => toast(e.message),
            )
        }
      />
    </>
  )
}

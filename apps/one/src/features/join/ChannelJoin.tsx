// A Channel's invite link inside the app: the Channel, and Join. Joining asks where its Posts show, unless Settings ›
// Feed says not to, or the person accepted the invite before signing up.
import { channelRowById } from "@nawah/client"
import type { ChannelPreview } from "@nawah/contracts"
import { useCallback, useEffect, useState } from "react"
import { channelHref, goHome, replace } from "../../app/nav.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Failed } from "../../ui/index.ts"
import { useChannelActions } from "../channels/data.ts"
import { NO_PHOTO, usePhoto } from "../shell/avatars.tsx"
import { DeadInvite, InvitePage, OpeningInvite } from "./InvitePage.tsx"

export const ChannelJoin = ({ code }: { code: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const act = useChannelActions()
  const [state, setState] = useState<ChannelPreview | "dead" | { readonly failed: string } | null>(null)
  const [accepted] = useState(() => getUi().joined?.code === code)
  const [pressed, setPressed] = useState(accepted)

  const load = useCallback(() => {
    setState(null)
    session
      .call("channels.previewInvite", { code })
      .then(setState, (e: Error & { readonly _tag?: string }) =>
        setState(e._tag === "NotFound" || e._tag === "Forbidden" ? "dead" : { failed: e.message }),
      )
  }, [session, code])
  useEffect(() => {
    if (getUi().joined !== null) setUi({ joined: null })
    load()
    // Failing leaves the page with its button.
    if (accepted)
      act.join("", code, session.getState().store.feedPrefs.defaultShowIn, null).catch(() => setPressed(false))
    // `act` is made anew on every draw.
  }, [load, accepted, session, code])

  const channel = state !== null && typeof state === "object" && "channel" in state ? state.channel : null
  const joined = channel !== null && channelRowById(store, channel.id)?.membership != null
  // Joined here, or in the sheet that asks where it shows: open it.
  useEffect(() => {
    if (pressed && joined && channel) void replace(channelHref(channel.id))
  }, [pressed, joined, channel])

  const photo = usePhoto(channel ?? NO_PHOTO)

  if (state === null || (channel && accepted && pressed)) return <OpeningInvite info={null} />
  if (state === "dead") return <DeadInvite info={null} kind="channel" problem="unknown" onLeave={goHome} />
  if (!("channel" in state)) return <Failed title={t("invite.failedTitle")} text={state.failed} onRetry={load} />
  const c = state.channel
  return (
    <InvitePage
      info={null}
      kind="channel"
      view={{ name: c.name, color: null, image: photo, count: c.subscriberCount, about: c.about, by: null }}
      posts={state.posts.slice(0, 2)}
      joined={joined}
      onJoin={() => {
        if (joined) return void replace(channelHref(c.id))
        setPressed(true)
        act.startJoin(c.id, code)
      }}
      onLeave={goHome}
    />
  )
}

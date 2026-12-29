// A place and a contact in a message, each as a card with what can be done with it.
import { directory, locationUrl, sameId, whoOf } from "@nawah/client"
import type { Contact, Location } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import type { ReactNode } from "react"
import { conversationHref, navigate } from "../../../app/nav.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Avatar, Icon, useToast } from "../../../ui/index.ts"
import { WhoAvatar } from "../../shell/avatars.tsx"
import type { MessageActions } from "./actions.ts"
import { useContentWidth } from "./room.ts"
import { ContentButton } from "./ContentButton.tsx"
import { MapTile } from "./MapTile.tsx"
import { openUrl } from "./open"

const Card = ({ children }: { children: ReactNode }) => (
  <div
    className="relative flex max-w-full flex-col overflow-hidden rounded-control"
    style={{ width: useContentWidth(300) }}
  >
    <span aria-hidden="true" className="absolute inset-0 bg-current opacity-7" />
    {children}
  </div>
)

const platform = process.env.ONE_PLATFORM === "android" ? "android" : process.env.ONE_PLATFORM === "ios" ? "ios" : "web"

export const LocationCard = ({ l }: { l: Location }) => (
  <Card>
    <MapTile l={l} className="h-32" />
    <div className="relative flex flex-col gap-2 px-3 pt-2 pb-2.5">
      <span className="flex flex-col">
        <b dir="auto" className="font-semibold wrap-anywhere">
          {l.title ?? t("location.label")}
        </b>
        <span className="text-meta opacity-70">
          <bdi>{l.address ?? `${l.latitude.toFixed(5)}, ${l.longitude.toFixed(5)}`}</bdi>
        </span>
      </span>
      <ContentButton onClick={() => void openUrl(locationUrl(l, platform))}>{t("see.maps")}</ContentButton>
    </div>
  </Card>
)

/** "Message": a chat with the contact, when they are a person on this server other than me. */
const useMessageContact = (memberId: string | null) => {
  const { store } = useSessionState()
  const session = useSession()
  const toast = useToast()
  if (!memberId?.startsWith("p_") || sameId(memberId, store.me?.person.id)) return null
  return () =>
    void session.call("chats.open", { personId: memberId as never }).then(
      (c) => void navigate(conversationHref(c.id)),
      (e: Error) => toast(e.message || t("common.error")),
    )
}

export const ContactCard = ({ c, act }: { c: Contact; act: MessageActions }) => {
  const { store } = useSessionState()
  const message = useMessageContact(c.memberId)
  const who = c.memberId ? whoOf(directory(store), c.memberId) : null
  return (
    <Card>
      <div className="relative flex flex-col gap-2.5 px-3 pt-2.5 pb-2.5">
        <div className="flex items-center gap-3">
          {who ? <WhoAvatar who={who} size={44} /> : <Avatar name={c.name} color={colorFor(c.name)} size={44} />}
          <span className="flex min-w-0 flex-1 flex-col">
            <b dir="auto" className="block truncate font-semibold">
              {c.name}
            </b>
            {[who?.handle ? `@${who.handle}` : null, c.phone, c.email].filter(Boolean).map((x) => (
              <span key={x} className="truncate text-meta opacity-70">
                <bdi dir="ltr">{x}</bdi>
              </span>
            ))}
          </span>
        </div>
        <div className="flex flex-wrap gap-2 empty:hidden">
          {message ? <ContentButton onClick={message}>{t("contact.message")}</ContentButton> : null}
          {c.memberId ? (
            <ContentButton onClick={() => act.profile(c.memberId!)}>{t("contact.profile")}</ContentButton>
          ) : null}
          {c.phone ? (
            <ContentButton label={c.phone} onClick={() => void openUrl(`tel:${c.phone}`)}>
              <Icon name="phone" size={18} />
            </ContentButton>
          ) : null}
          {c.email ? (
            <ContentButton label={c.email} onClick={() => void openUrl(`mailto:${c.email}`)}>
              <Icon name="mail" size={18} />
            </ContentButton>
          ) : null}
        </div>
      </div>
    </Card>
  )
}

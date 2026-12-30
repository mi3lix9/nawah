// Port of apps/web/src/features/group/photo.ts (the avatars): a Group's, person's or Bot's photo, or its initials
// while there is none (or it hasn't loaded). Photos load once per `photoKey` into a page-wide cache, as data URLs
// (object URLs are web-only).
import { tClient, type Who } from "@nawah/client"
import type { Bot, BotAvatar as Look, Channel, Group, Person } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { palette } from "@nawah/ui/tokens"
import { useEffect, useSyncExternalStore } from "react"
import { useSession } from "../../session/provider.tsx"
import { Character } from "../bot/avatar/Character" // no extension: the platform file wins
import { useCanDraw } from "../bot/avatar/canDraw" // the same
import { behind, type CharacterState } from "../bot/avatar/draw.ts"
import { Avatar, type AvatarProps } from "../../ui/index.ts"
import { useMobile } from "../../app/layout.ts"

/** A list row's photo: Telegram's 54 on a phone, 40 in the desktop sidebar. */
export const useRowAvatar = () => (useMobile() ? 54 : 40)

type Photoed = { readonly id: string; readonly photoUpdatedAt: number | null }

/** The photo cache key (ids are prefixed, so no clash): a new photo gets a new `photoUpdatedAt`, so a new key. */
export const photoKey = (x: Photoed) => (x.photoUpdatedAt === null ? null : `${x.id}:${x.photoUpdatedAt}`)

/** key → data URL; "" while loading or when it can't load (the initials show). */
const photos = new Map<string, string>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

/** The loaded photo for `x` (a Group with `group`), or null; starts loading it the first time it's asked for. */
export const usePhoto = (x: Photoed, group = false): string | null => {
  const session = useSession()
  const key = photoKey(x)
  const url = useSyncExternalStore(subscribe, () => (key === null ? "" : (photos.get(key) ?? "")))
  useEffect(() => {
    if (key === null || photos.has(key)) return
    photos.set(key, "")
    void (
      group
        ? session.call("groups.photo", { groupId: x.id as never })
        : x.id.startsWith("ch_")
          ? session.call("channels.photo", { channelId: x.id as never })
          : session.call("accounts.photo", { memberId: x.id as never })
    )
      .then((p) => `data:${p.contentType};base64,${p.data}`)
      .catch(() => "")
      .then((u) => {
        photos.set(key, u)
        listeners.forEach((l) => l())
      })
  }, [session, key, group, x.id])
  return url || null
}

/** For `usePhoto` while what it draws is still to come. */
export const NO_PHOTO: Photoed = { id: "", photoUpdatedAt: null }

/** A loaded photo by its key (PhotoView), or null. */
export const usePhotoByKey = (key: string) => useSyncExternalStore(subscribe, () => photos.get(key) || null)

type Extra = Omit<AvatarProps, "name" | "color" | "bot" | "photo" | "shape" | "size"> & { size?: number }

/** The Group photo, or its colored initials tile. `alt` names it; decorative without. */
export const GroupAvatar = ({
  group,
  size,
  alt,
}: {
  group: Pick<Group, "id" | "name" | "photoUpdatedAt">
  size: number
  alt?: string
}) => (
  <Avatar
    name={group.name}
    color={colorFor(group.name)}
    shape="square"
    size={size}
    photo={usePhoto(group, true)}
    {...(alt === undefined ? {} : { alt })}
  />
)

export const PersonAvatar = ({
  person,
  ...o
}: {
  person: Pick<Person, "id" | "displayName" | "avatarColor" | "photoUpdatedAt"> & Partial<Pick<Person, "deleted">>
} & Extra) => (
  <Avatar
    name={person.deleted ? tClient("who.deleted") : person.displayName}
    color={person.avatarColor}
    photo={usePhoto(person)}
    {...o}
  />
)

export const BOT_COLOR = palette.light.bot

const STATES: Partial<Record<NonNullable<AvatarProps["dot"]>, CharacterState>> = {
  idle: "idle",
  working: "working",
  "needs-you": "waiting",
}

/** What draws a Bot's character; null: it has none, or this app can't draw it. `live` moves it as the Bot's state does. */
export const useLook = (avatar: Look | null | undefined, live?: AvatarProps["dot"] | "follow") =>
  useCanDraw(avatar ?? null) && avatar
    ? {
        color: behind(avatar.color),
        face: (size: number) => (
          <Character
            avatar={avatar}
            size={size}
            state={live === "follow" ? "idle" : live ? (STATES[live] ?? null) : null}
            follow={live === "follow"}
          />
        ),
      }
    : null

/** `live`: a large one, alone on its screen, that moves; in lists they stay still. */
export const BotAvatar = ({
  bot,
  live = false,
  ...o
}: { bot: Pick<Bot, "id" | "displayName" | "photoUpdatedAt" | "avatar">; live?: boolean } & Extra) => (
  <Avatar
    name={bot.displayName}
    color={BOT_COLOR}
    bot
    photo={usePhoto(bot)}
    {...useLook(bot.avatar, live ? (o.dot ?? "follow") : null)}
    {...o}
  />
)

/** Anyone in the member directory (a message's author, an Inbox actor, a mention). */
export const WhoAvatar = ({ who, ...o }: { who: Who } & Extra) => (
  <Avatar name={who.name} color={who.color} bot={who.bot} photo={usePhoto(who)} {...useLook(who.avatar)} {...o} />
)

/** A channel's photo or initials; `badge` adds the small 📢 on the photo (a channel row among chats). */
export const ChannelAvatar = ({
  channel,
  size,
  badge,
}: {
  channel: Pick<Channel, "id" | "name" | "photoUpdatedAt">
  size: number
  badge?: boolean
}) => (
  <span className="relative inline-flex shrink-0">
    <Avatar name={channel.name} color={colorFor(channel.name)} shape="square" size={size} photo={usePhoto(channel)} />
    {badge ? (
      <span
        aria-hidden="true"
        data-channel-badge=""
        className="absolute -end-1 -bottom-1 flex h-4.5 w-4.5 items-center justify-center overflow-hidden rounded-full bg-bg text-label leading-none shadow-xs ring-1 ring-rule"
      >
        📢
      </span>
    ) : null}
  </span>
)

import type { Group } from "@nawah/contracts"
import { Avatar, type AvatarOptions, colorFor } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import type { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"

type H = Html.H<Message>

/** The photo cache key: a new photo gets a new `photoUpdatedAt`, so a new key. */
export const photoKey = (g: Pick<Group, "id" | "photoUpdatedAt">) =>
  g.photoUpdatedAt === null ? null : `${g.id}:${g.photoUpdatedAt}`

/** The Group photo, or its colored initials tile while there is none (or it hasn't loaded). `alt` names it; decorative without. */
export const GroupAvatar = (
  h: H,
  model: Model,
  g: Pick<Group, "id" | "name" | "photoUpdatedAt">,
  size: number,
  alt?: string,
) => {
  const key = photoKey(g)
  const url = key && model.ui.photos[key]
  return url
    ? h.img
        .attrs({ src: url, alt: alt ?? "", width: String(size), height: String(size) })
        .class("shrink-0 object-cover")
        .style({ width: `${size}px`, height: `${size}px`, borderRadius: `${Math.round(size * 0.28)}px` })
    : Avatar(h, { name: g.name, color: colorFor(g.name), shape: "square", size })
}

type HasPhoto = { readonly id: string; readonly photoUpdatedAt: number | null }

/** A person's photo cache key, `p:<personId>:<photoUpdatedAt>`; null without a photo. */
export const personPhotoKey = (p: HasPhoto) => (p.photoUpdatedAt === null ? null : `p:${p.id}:${p.photoUpdatedAt}`)

/** A person's Avatar with their photo once it has loaded; initials until then. */
export const PersonAvatar = (h: H, model: Model, p: HasPhoto, o: AvatarOptions) => {
  const key = personPhotoKey(p)
  return Avatar(h, { ...o, photo: (key && model.ui.photos[key]) || null })
}

import type { Who } from "@nawah/client"
import type { Bot, Group, Person } from "@nawah/contracts"
import { Avatar, type AvatarOptions, Button, colorFor } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import type { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

/** The photo cache key for a Group, person or Bot (ids are prefixed, so no clash): a new photo gets a new `photoUpdatedAt`, so a new key. */
export const photoKey = (x: { readonly id: string; readonly photoUpdatedAt: number | null }) =>
  x.photoUpdatedAt === null ? null : `${x.id}:${x.photoUpdatedAt}`

/** The loaded object URL, or null while there is none (or it hasn't loaded). */
const photoUrl = (model: Model, x: { readonly id: string; readonly photoUpdatedAt: number | null }) => {
  const key = photoKey(x)
  return (key && model.ui.photos[key]) || null
}

/** The Group photo, or its colored initials tile while there is none (or it hasn't loaded). `alt` names it; decorative without. */
export const GroupAvatar = (
  h: H,
  model: Model,
  g: Pick<Group, "id" | "name" | "photoUpdatedAt">,
  size: number,
  alt?: string,
) => {
  const url = photoUrl(model, g)
  return url
    ? h.img
        .attrs({ src: url, alt: alt ?? "", width: String(size), height: String(size) })
        .class("shrink-0 object-cover")
        .style({ width: `${size}px`, height: `${size}px`, borderRadius: `${Math.round(size * 0.28)}px` })
    : Avatar(h, { name: g.name, color: colorFor(g.name), shape: "square", size })
}

type Extra = Omit<AvatarOptions, "name" | "color" | "bot" | "photo">

/** A person's photo, or their initials while there is none. */
export const PersonAvatar = (
  h: H,
  model: Model,
  p: Pick<Person, "id" | "displayName" | "avatarColor" | "photoUpdatedAt">,
  o: Extra,
) => Avatar(h, { name: p.displayName, color: p.avatarColor, photo: photoUrl(model, p), ...o })

export const BOT_COLOR = "#4f46e5"

/** A Bot's photo, or the bot icon while there is none. */
export const BotAvatar = (h: H, model: Model, b: Pick<Bot, "id" | "displayName" | "photoUpdatedAt">, o: Extra) =>
  Avatar(h, { name: b.displayName, color: BOT_COLOR, bot: true, photo: photoUrl(model, b), ...o })

/** Anyone in the member directory (a message's author, an Inbox actor, a mention). */
export const WhoAvatar = (h: H, model: Model, w: Who, o: Extra) =>
  Avatar(h, { name: w.name, color: w.color, bot: w.bot, photo: photoUrl(model, w), ...o })

/** "Change photo" (a file picker) and, when there is one, "Remove photo". */
export const PhotoButtons = (h: H, pick: (files: ReadonlyArray<File>) => Message, remove: Message | null) =>
  h.div.class("flex flex-wrap gap-2").children(
    h.label
      .class(
        "inline-flex h-9 cursor-pointer items-center rounded-full border border-[var(--rule-strong)] px-4 text-sm font-semibold hover:bg-[var(--hover)] focus-within:outline-2 focus-within:outline-[var(--accent)]",
      )
      .children(
        t("settings.changePhoto"),
        h.input
          .attrs({ type: "file", accept: "image/*" })
          .class("sr-only")
          .value("")
          .on("change", ({ files }) => pick(files)),
      ),
    remove ? Button(h, "ghost").class("h-9").on("click", remove).children(t("settings.removePhoto")) : null,
  )

/** The server's answer to a failed photo upload, inline. */
export const PhotoError = (h: H, reason: string | null | undefined) =>
  reason ? h.p.attr("role", "alert").class("rounded-xl bg-[var(--warn-soft)] p-3 text-sm").children(reason) : null

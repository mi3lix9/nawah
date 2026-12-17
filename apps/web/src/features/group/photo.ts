import type { Who } from "@nawah/client"
import type { Bot, Group, Person } from "@nawah/contracts"
import { Avatar, type AvatarOptions, colorFor, Icon, Menu, MenuItem } from "@nawah/ui"
import type { View } from "effect/ui"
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

/** The server's answer to a failed photo upload, inline. */
export const PhotoError = (h: H, reason: string | null | undefined) =>
  reason ? h.p.attr("role", "alert").class("rounded-lg bg-[var(--warn-soft)] p-3 text-sm").children(reason) : null

/**
 * A large avatar that opens View / Change / Remove photo: a camera badge says it can change, a dark overlay
 * on hover says how. View and Remove only show when there is a photo.
 */
export const PhotoMenu = (
  h: H,
  o: {
    readonly avatar: View.Input<Message>
    readonly open: boolean
    readonly toggle: Message
    readonly close: Message
    readonly pick: (files: ReadonlyArray<File>) => Message
    /** null while there is no photo. */
    readonly view: Message | null
    readonly remove: Message | null
  },
) => {
  const overlays = [
    h.span
      .attr("aria-hidden", "true")
      .class(
        "absolute inset-0 flex flex-col items-center justify-center gap-0.5 rounded-full bg-black/50 text-[11px] font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100",
      )
      .children(Icon(h, "camera", 20), t("settings.changePhoto")),
    h.span
      .attr("aria-hidden", "true")
      .class(
        "absolute -end-0.5 -bottom-0.5 flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-[var(--bg)] bg-[var(--accent)] text-[var(--accent-ink)] shadow-xs",
      )
      .children(Icon(h, "camera", 15)),
  ]
  // No photo: a menu of one item is a detour, so the photo is the file picker itself.
  if (o.view === null && o.remove === null)
    return h.label
      .class(
        "group relative block shrink-0 cursor-pointer rounded-full focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-[var(--accent)]",
      )
      .children(
        o.avatar,
        ...overlays,
        h.input
          .attrs({ type: "file", accept: "image/*", "aria-label": t("settings.changePhoto") })
          .class("sr-only")
          .value("")
          .on("change", ({ files }) => o.pick(files)),
      )
  return h.div.class("relative shrink-0").children(
    h.button
      .attrs({
        type: "button",
        "aria-label": t("settings.photoOptions"),
        "aria-haspopup": "menu",
        "aria-expanded": o.open ? "true" : "false",
      })
      .class(
        "group relative block rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]",
      )
      .on("click", o.toggle)
      .children(o.avatar, ...overlays),
    o.open
      ? [
          // A click anywhere else closes the menu.
          h.button
            .attrs({ type: "button", tabindex: "-1", "aria-hidden": "true" })
            .class("fixed inset-0 z-20 cursor-default")
            .on("click", o.close),
          Menu(h, t("settings.photoOptions"))
            // Below the photo, start-aligned, 6px off (shadcn's side="bottom" align="start").
            .class("absolute start-0 top-full mt-1.5")
            .children(
              o.view ? MenuItem(h, { label: t("settings.viewPhoto"), icon: "image" }).on("click", o.view) : null,
              // The file input covers the item, so it takes focus, Enter and clicks like any menu item.
              h.label
                .class(
                  "relative flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-[var(--hover)] focus-within:bg-[var(--hover)] [&_svg]:text-[var(--muted)]",
                )
                .children(
                  Icon(h, "camera", 16),
                  t("settings.changePhoto"),
                  h.input
                    .attrs({
                      type: "file",
                      accept: "image/*",
                      role: "menuitem",
                      "aria-label": t("settings.changePhoto"),
                    })
                    .class("absolute inset-0 cursor-pointer opacity-0")
                    .value("")
                    .on("change", ({ files }) => o.pick(files)),
                ),
              o.remove
                ? MenuItem(h, { label: t("settings.removePhoto"), icon: "trash", danger: true }).on("click", o.remove)
                : null,
            ),
        ]
      : null,
  )
}

/** A photo, full size, on black: the body of the PhotoView sheet. */
export const PhotoLightbox = (h: H, model: Model, key: string, name: string) => {
  const url = model.ui.photos[key]
  return h.div
    .class("flex min-h-60 items-center justify-center bg-black")
    .children(
      url
        ? h.img.attrs({ src: url, alt: name }).class("max-h-[75vh] w-full object-contain")
        : h.p.attr("role", "status").class("text-sm text-white/70").children(t("common.loading")),
    )
}

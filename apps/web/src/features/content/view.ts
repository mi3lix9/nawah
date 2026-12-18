// How each kind of message content looks in the chat (specs/rich-messages/SPEC.md, "How each kind looks").
import type { Content, Media, Message as ChatMessage } from "@nawah/contracts"
import {
  albumLayout,
  canClose,
  canMark,
  canVote,
  checklistProgress,
  directory,
  formatBytes,
  formatDuration,
  locationUrl,
  pollLeader,
  pollPercents,
  type PollContent,
  sameId,
  type TodoContent,
  whoOf,
} from "@nawah/client"
import { Avatar, colorFor, dirOf, locale } from "@nawah/ui"
import { Mount, type View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { t } from "../../i18n.ts"
import { WhoAvatar } from "../group/photo.ts"
import { CIcon, type ContentIconName } from "./icons.ts"
import { Swipe } from "../../platform/swipe.ts"
import { MediaSrc, PlayAudio } from "./media.ts"

type H = Html.H<Message>

const ignore = Mount.map(() => Message.Ignored())
const src = (id: string) => MediaSrc({ id }).pipe(ignore)

/** Whether a message shows an album (photos and videos): its time then sits on the picture when there's no caption. */
export const isAlbum = (c: Content | null | undefined): boolean =>
  c?._tag === "media" && c.items.length > 0 && c.items.every((i) => i.kind === "image" || i.kind === "video")

/** The album's width: Telegram's, a little narrower than the bubble's cap. */
const ALBUM_W = "min(340px, 72vw)"

const Album = (h: H, m: ChatMessage, items: ReadonlyArray<Media>, overlay: View.Content<Message> | null) => {
  const rows = albumLayout(items.map((i) => (i.width && i.height ? i.width / i.height : 1)))
  return h.div
    .attr("data-album", "")
    .class("relative -mx-2 -mt-0.5 flex flex-col gap-0.5 overflow-hidden rounded-[10px]")
    .style({ width: ALBUM_W })
    .children(
      rows.map((row, r) =>
        h.div
          .key(`r${r}`)
          .class("flex gap-0.5")
          .style({ aspectRatio: String(1 / row.height) })
          .children(
            row.tiles.map(({ index, width }) => {
              const item = items[index]!
              return h.button
                .key(item.id)
                .attrs({
                  type: "button",
                  "aria-label": t(item.kind === "video" ? "content.openVideo" : "content.openPhoto"),
                })
                .class("relative min-w-0 overflow-hidden bg-[color-mix(in_srgb,currentColor_12%,transparent)]")
                .style({ flex: `${width} 1 0` })
                .on("click", Message.OpenedMedia({ messageId: m.id, index }))
                .children(
                  item.kind === "video"
                    ? [
                        h.video
                          .attrs({ muted: "", playsinline: "", preload: "metadata" })
                          .class("h-full w-full object-cover")
                          .onMount(src(item.id)),
                        h.span
                          .class(
                            "absolute inset-0 m-auto flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm",
                          )
                          .children(CIcon(h, "play", 20)),
                        item.durationMs !== null
                          ? h.span
                              .class(
                                "absolute start-1.5 top-1.5 rounded-full bg-black/50 px-1.5 text-[11px] leading-5 text-white tabular-nums",
                              )
                              .children(formatDuration(item.durationMs))
                          : null,
                      ]
                    : h.img
                        .attrs({ alt: "", loading: "lazy", draggable: "false" })
                        .class("h-full w-full object-cover")
                        .onMount(src(item.id)),
                )
            }),
          ),
      ),
      overlay
        ? h.div
            .class("pointer-events-none absolute end-1.5 bottom-1.5 rounded-full bg-black/45 px-1.5 py-0.5 text-white")
            .children(overlay)
        : null,
    )
}

const Round = (h: H, icon: ContentIconName, mine: boolean) =>
  h.span
    .class(
      "flex h-11 w-11 shrink-0 items-center justify-center rounded-full",
      mine ? "bg-[color-mix(in_srgb,currentColor_14%,transparent)]" : "bg-[var(--accent)] text-[var(--accent-ink)]",
    )
    .children(CIcon(h, icon, 20))

const FileRow = (h: H, item: Media, mine: boolean) =>
  h.a
    .attrs({
      download: item.name,
      target: "_blank",
      rel: "noopener",
      "aria-label": `${t("content.download")} ${item.name}`,
    })
    .class(
      "-mx-1 flex min-w-56 items-center gap-3 rounded-lg p-1 hover:bg-[color-mix(in_srgb,currentColor_8%,transparent)]",
    )
    .onMount(src(item.id))
    .children(
      Round(h, "file", mine),
      h.span
        .class("flex min-w-0 flex-col")
        .children(
          h.span.attr("dir", "auto").class("truncate text-[15px] font-medium").children(item.name),
          h.span
            .class("flex items-center gap-1 text-xs opacity-70 tabular-nums")
            .children(CIcon(h, "download", 12), formatBytes(item.size)),
        ),
    )

/** Play, the waveform (voice) or the name (audio), and the time left. */
const Player = (h: H, item: Media, mine: boolean) => {
  const voice = item.kind === "voice"
  const bars = item.waveform ?? Array.from({ length: 48 }, () => 4)
  const wave = (cls: string) =>
    h.span
      .attr("aria-hidden", "true")
      .class("absolute inset-0 flex items-center gap-[2px]", cls)
      .children(
        bars.map((b, i) =>
          h.span
            .key(String(i))
            .class("w-[2px] shrink-0 rounded-full bg-current")
            .style({ height: `${Math.max(12, (b / 31) * 100)}%` }),
        ),
      )
  return h.div
    .attrs({ "data-player": item.kind })
    .class("group flex min-w-56 items-center gap-3 py-0.5")
    .onMount(PlayAudio({ id: item.id }).pipe(ignore))
    .children(
      h.button
        .attrs({ type: "button", "data-play": "", "aria-label": t("content.play") })
        .class(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-full",
          mine ? "bg-[color-mix(in_srgb,currentColor_14%,transparent)]" : "bg-[var(--accent)] text-[var(--accent-ink)]",
        )
        .children(
          h.span.class("group-data-[playing]:hidden").children(CIcon(h, "play", 20)),
          h.span.class("hidden group-data-[playing]:block").children(CIcon(h, "pause", 20)),
        ),
      h.span.class("flex min-w-0 flex-1 flex-col gap-1").children(
        voice
          ? h.span
              .attrs({ "data-seek": "", role: "presentation" })
              .class("relative block h-6 w-[148px] cursor-pointer overflow-hidden")
              .children(
                wave("opacity-35"),
                wave(
                  mine
                    ? "[clip-path:inset(0_calc((1-var(--progress,0))*100%)_0_0)] rtl:[clip-path:inset(0_0_0_calc((1-var(--progress,0))*100%))]"
                    : "text-[var(--accent)] [clip-path:inset(0_calc((1-var(--progress,0))*100%)_0_0)] rtl:[clip-path:inset(0_0_0_calc((1-var(--progress,0))*100%))]",
                ),
              )
          : [
              h.span.attr("dir", "auto").class("truncate text-[15px] font-medium").children(item.name),
              h.span
                .attrs({ "data-seek": "", role: "presentation" })
                .class(
                  "relative block h-1 cursor-pointer rounded-full bg-[color-mix(in_srgb,currentColor_18%,transparent)]",
                )
                .children(
                  h.span
                    .class("absolute inset-y-0 start-0 rounded-full", mine ? "bg-current" : "bg-[var(--accent)]")
                    .style({ width: "calc(var(--progress, 0) * 100%)" }),
                ),
            ],
        h.span
          .attrs({ "data-clock": item.durationMs === null ? "" : formatDuration(item.durationMs) })
          .class("text-xs opacity-70 tabular-nums"),
      ),
    )
}

const LocationCard = (h: H, c: Extract<Content, { _tag: "location" }>) => {
  const l = c.location
  return h.a
    .attrs({
      href: locationUrl(l, "web"),
      target: "_blank",
      rel: "noopener noreferrer",
      "aria-label": `${t("content.openMap")}: ${l.title ?? t("content.location")}`,
    })
    .class("-mx-2 -mt-0.5 block overflow-hidden rounded-[10px]")
    .style({ width: "min(300px, 70vw)" })
    .children(
      h.span.class("map-tile relative block h-36").children(
        h.span
          .class(
            "absolute start-1/2 top-1/2 -translate-x-1/2 -translate-y-full text-[var(--danger)] drop-shadow rtl:translate-x-1/2",
          )
          .children(
            h.svg
              .attrs({ viewBox: "0 0 24 24", width: "34", height: "34", fill: "currentColor", "aria-hidden": "true" })
              .children(
                h.path.attr(
                  "d",
                  "M12 2a8 8 0 0 0-8 8c0 5 5.5 10.2 7.4 11.8a1 1 0 0 0 1.2 0C14.5 20.2 20 15 20 10a8 8 0 0 0-8-8z",
                ),
                h.circle.attrs({ cx: "12", cy: "10", r: "3", fill: "white" }),
              ),
          ),
        h.span
          .attr("dir", "ltr")
          .class(
            "absolute start-2 bottom-2 rounded bg-[var(--bg)]/80 px-1.5 text-[11px] text-[var(--ink-2)] tabular-nums",
          )
          .children(`${l.latitude.toFixed(5)}, ${l.longitude.toFixed(5)}`),
      ),
      h.span.class("flex flex-col px-2.5 pt-1.5").children(
        h.span
          .attr("dir", "auto")
          .class("truncate font-medium")
          .children(l.title ?? t("content.location")),
        l.address ? h.span.attr("dir", "auto").class("truncate text-xs opacity-70").children(l.address) : null,
      ),
    )
}

const ContactCard = (h: H, model: Model, c: Extract<Content, { _tag: "contact" }>) => {
  const k = c.contact
  const member = k.memberId ? whoOf(directory(model.store), k.memberId) : null
  const me = sameId(k.memberId, model.store.me?.person.id)
  return h.div.class("flex min-w-60 flex-col gap-2").children(
    h.div.class("flex items-center gap-3").children(
      member
        ? WhoAvatar(h, model, member, { size: 44 })
        : Avatar(h, { name: k.name, color: colorFor(k.name), size: 44 }),
      h.div.class("flex min-w-0 flex-col").children(
        h.span.attr("dir", "auto").class("truncate font-medium").children(k.name),
        k.phone
          ? h.span
              .attrs({ dir: "ltr" })
              .class("flex items-center gap-1 text-sm opacity-75")
              .children(CIcon(h, "phone", 12), k.phone)
          : null,
        k.email
          ? h.span
              .attrs({ dir: "ltr" })
              .class("flex items-center gap-1 truncate text-sm opacity-75")
              .children(CIcon(h, "mail", 12), k.email)
          : null,
        member && !k.phone && !k.email && member.handle
          ? h.span.attrs({ dir: "ltr" }).class("text-sm opacity-75").children(`@${member.handle}`)
          : null,
      ),
    ),
    member && !me
      ? h.div
          .class("-mx-3 -mb-0.5 grid grid-cols-2 border-t border-[color-mix(in_srgb,currentColor_15%,transparent)]")
          .children(
            h.button
              .attr("type", "button")
              .class("py-2 text-sm font-medium hover:bg-[color-mix(in_srgb,currentColor_8%,transparent)]")
              .on(
                "click",
                member.bot
                  ? Message.ClickedOpenBotChat({ botId: member.id })
                  : Message.ClickedOpenChat({ personId: member.id }),
              )
              .children(t("content.message")),
            h.button
              .attr("type", "button")
              .class(
                "border-s border-[color-mix(in_srgb,currentColor_15%,transparent)] py-2 text-sm font-medium hover:bg-[color-mix(in_srgb,currentColor_8%,transparent)]",
              )
              .on("click", Message.ClickedProfile({ memberId: member.id }))
              .children(t("content.viewProfile")),
          )
      : null,
  )
}

/** A select circle for a poll option or a checklist item: round, drawn, never the system's control. */
const Circle = (h: H, on: boolean, square = false) =>
  h.span
    .attr("aria-hidden", "true")
    .class(
      "flex h-5 w-5 shrink-0 items-center justify-center border-2",
      square ? "rounded-md" : "rounded-full",
      on ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]" : "border-current opacity-50",
    )
    .children(on ? CIcon(h, "check", 12) : null)

const PollView = (h: H, model: Model, m: ChatMessage, c: PollContent, mine: boolean) => {
  const me = model.store.me?.person.id ?? ""
  const voted = c.mine.length > 0
  const results = voted || c.closed
  const percents = pollPercents(c)
  const leader = pollLeader(c)
  const picks = model.ui.pollPicks[m.id] ?? []
  const dir = directory(model.store)
  const accent = mine ? "bg-[color-mix(in_srgb,currentColor_55%,transparent)]" : "bg-[var(--accent)]"
  const kind = c.closed
    ? t("poll.closed")
    : `${t(c.poll.anonymous ? "poll.anonymous" : "poll.public")}${c.poll.multiple ? ` · ${t("poll.multiple")}` : ""}`
  return h.div
    .attrs({ "data-poll": "", role: "group", "aria-label": c.poll.question })
    .class("flex min-w-64 flex-col gap-1")
    .children(
      h.p.attr("dir", "auto").class("font-semibold").children(c.poll.question),
      h.p.class("-mt-0.5 mb-1 text-xs opacity-70").children(kind),
      c.poll.options.map((o, i) => {
        const tally = c.tallies.find((x) => x.optionId === o.id)
        const count = tally?.count ?? 0
        const chosen = c.mine.includes(o.id)
        if (results)
          return h.div
            .key(o.id)
            .attrs({ "data-option": o.id, "aria-label": `${o.text}: ${percents[i]}%` })
            .class("flex flex-col gap-1 py-1")
            .children(
              h.div.class("flex items-center gap-2 text-[15px]").children(
                h.span
                  .class("w-10 shrink-0 text-end text-sm font-semibold whitespace-nowrap tabular-nums")
                  .children(`${percents[i]}%`),
                h.span
                  .attr("dir", "auto")
                  .class("min-w-0 flex-1", leader === o.id && "font-medium")
                  .children(o.text),
                chosen ? h.span.class(mine ? "" : "text-[var(--accent)]").children(CIcon(h, "check", 14)) : null,
                !c.poll.anonymous && tally && tally.memberIds.length > 0
                  ? h.span.class("flex -space-x-1.5 rtl:space-x-reverse").children(
                      tally.memberIds.slice(0, 3).map((id) =>
                        h.span
                          .key(id)
                          .class("rounded-full ring-1 ring-[var(--bg)]")
                          .children(WhoAvatar(h, model, whoOf(dir, id), { size: 16 })),
                      ),
                    )
                  : null,
              ),
              h.div
                .class("ms-12 h-1 rounded-full bg-[color-mix(in_srgb,currentColor_12%,transparent)]")
                .children(
                  h.div
                    .class("h-1 rounded-full transition-[width] duration-300", accent, count === 0 && "opacity-0")
                    .style({ width: `${Math.max(percents[i]!, 2)}%` }),
                ),
            )
        const on = picks.includes(o.id)
        return h.button
          .key(o.id)
          .attrs({
            type: "button",
            role: c.poll.multiple ? "checkbox" : "radio",
            "aria-checked": on ? "true" : "false",
            "data-option": o.id,
          })
          .class(
            "-mx-1 flex items-center gap-2.5 rounded-md px-1 py-1.5 text-start text-[15px] hover:bg-[color-mix(in_srgb,currentColor_8%,transparent)] disabled:opacity-60",
          )
          .disabled(!canVote(c))
          .on("click", Message.ClickedPollOption({ messageId: m.id, optionId: o.id }))
          .children(Circle(h, on, c.poll.multiple), h.span.attr("dir", "auto").class("min-w-0 flex-1").children(o.text))
      }),
      h.div.class("mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm").children(
        h.span.class("me-auto text-xs opacity-70").children(t("poll.votes", { count: c.voters })),
        !results && c.poll.multiple
          ? h.button
              .attr("type", "button")
              .class("font-semibold disabled:opacity-40", !mine && "text-[var(--accent)]")
              .disabled(picks.length === 0)
              .on("click", Message.ClickedVote({ messageId: m.id }))
              .children(t("poll.vote"))
          : null,
        voted && canVote(c)
          ? h.button
              .attr("type", "button")
              .class("font-semibold", !mine && "text-[var(--accent)]")
              .on("click", Message.ClickedRetractVote({ messageId: m.id }))
              .children(t("poll.retract"))
          : null,
        canClose(m, c, me)
          ? h.button
              .attr("type", "button")
              .class("font-semibold", !mine && "text-[var(--accent)]")
              .on("click", Message.ClickedClosePoll({ messageId: m.id }))
              .children(t("poll.close"))
          : null,
      ),
    )
}

const TodoView = (h: H, model: Model, m: ChatMessage, c: TodoContent) => {
  const me = model.store.me?.person.id ?? ""
  const can = canMark(m, c, me)
  const p = checklistProgress(c)
  const dir = directory(model.store)
  return h.div
    .attrs({ "data-todo": "", role: "group", "aria-label": c.todo.title })
    .class("flex min-w-64 flex-col gap-0.5")
    .children(
      h.p.attr("dir", "auto").class("font-semibold").children(c.todo.title),
      h.p.class("mb-1 text-xs opacity-70").children(t("checklist.progress", { done: p.done, count: p.total })),
      c.todo.items.map((item) => {
        const mark = c.done.find((d) => d.itemId === item.id)
        const who = mark ? whoOf(dir, mark.by) : null
        return h.button
          .key(item.id)
          .attrs({ type: "button", role: "checkbox", "aria-checked": mark ? "true" : "false", "data-item": item.id })
          .class(
            "-mx-1 flex items-center gap-2.5 rounded-md px-1 py-1.5 text-start text-[15px] enabled:hover:bg-[color-mix(in_srgb,currentColor_8%,transparent)] disabled:cursor-default",
          )
          .disabled(!can)
          .on("click", Message.ClickedTodoItem({ messageId: m.id, itemId: item.id, done: !mark }))
          .children(
            Circle(h, mark !== undefined),
            h.span.class("flex min-w-0 flex-1 flex-col").children(
              h.span
                .attr("dir", "auto")
                .class(mark && "line-through opacity-70")
                .children(item.text),
              who
                ? h.span
                    .class("flex items-center gap-1 text-xs opacity-70")
                    .children(WhoAvatar(h, model, who, { size: 14 }), who.name)
                : null,
            ),
          )
      }),
    )
}

/** The content part of a message's bubble, above its caption. `overlay`: the time, laid on an album without a caption. */
export const ContentBlock = (
  h: H,
  model: Model,
  m: ChatMessage,
  mine: boolean,
  overlay: View.Content<Message> | null,
) => {
  const c = m.content
  if (!c) return null
  switch (c._tag) {
    case "media": {
      if (isAlbum(c)) return Album(h, m, c.items, overlay)
      return h.div
        .class("flex flex-col gap-1")
        .children(
          c.items.map((item) =>
            h.div
              .key(item.id)
              .children(
                item.kind === "voice" || item.kind === "audio" ? Player(h, item, mine) : FileRow(h, item, mine),
              ),
          ),
        )
    }
    case "location":
      return LocationCard(h, c)
    case "contact":
      return ContactCard(h, model, c)
    case "poll":
      return PollView(h, model, m, c, mine)
    case "todo":
      return TodoView(h, model, m, c)
  }
}

/** The full-screen viewer of an album: one photo or video at a time, arrows and swipe between them, zoom on photos. */
export const MediaViewerBody = (h: H, model: Model, messageId: string, index: number, zoom: boolean) => {
  const m = [...Object.values(model.store.messages), ...Object.values(model.store.threads)]
    .flat()
    .find((x) => x.id === messageId)
  const items = m?.content?._tag === "media" ? m.content.items : []
  const item = items[index]
  if (!item) return null
  const arrow = (delta: number, label: string, icon: ContentIconName, side: string) =>
    h.button
      .attrs({ type: "button", "aria-label": label })
      .class(
        "absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25 max-md:hidden",
        side,
      )
      .on("click", Message.MovedMedia({ delta }))
      .children(CIcon(h, icon, 22))
  const root = h.div.attrs({ "data-viewer": "", tabindex: "-1" })
  // Telegram: on a phone, swipe toward the line's start for the next item, toward its end for the previous.
  return (
    model.mobile && !zoom
      ? root.onMount(
          Swipe({ toStart: true, toEnd: true, edge: false, threshold: 48 }).pipe(
            Mount.map((e) => Message.MovedMedia({ delta: e._tag === "start" ? 1 : -1 })),
          ),
        )
      : root
  )
    .class("relative flex min-h-0 w-full flex-1 items-center justify-center overflow-auto bg-black")
    .on("keydown", (k) =>
      k.key === "ArrowRight" || k.key === "ArrowLeft"
        ? Message.MovedMedia({ delta: (k.key === "ArrowRight") !== (dirOf(locale()) === "rtl") ? 1 : -1 })
        : undefined,
    )
    .children(
      item.kind === "video"
        ? h.video
            .key(item.id)
            .attrs({ controls: "", autoplay: "", playsinline: "" })
            .class("max-h-full max-w-full")
            .onMount(src(item.id))
        : h.img
            .key(item.id)
            .attrs({ alt: item.name, draggable: "false" })
            .class(
              "touch-pinch-zoom transition-transform duration-200",
              zoom ? "max-w-none scale-100 cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in",
            )
            .on("click", Message.ToggledZoom())
            .onMount(src(item.id)),
      index > 0 ? arrow(-1, t("viewer.previous"), "chevronLeft", "start-3") : null,
      index < items.length - 1 ? arrow(1, t("viewer.next"), "chevronRight", "end-3") : null,
      items.length > 1
        ? h.span
            .class(
              "absolute bottom-4 start-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-sm text-white tabular-nums rtl:translate-x-1/2",
            )
            .children(t("viewer.count", { index: index + 1, count: items.length }))
        : null,
    )
}

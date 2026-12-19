// The attach menu (Telegram's): a bottom sheet on a phone that drags to full screen, a popover from the paperclip on
// desktop. One component, the same tabs and forms in both.
import { MAX_ALBUM, MAX_BODY, MAX_POLL_OPTIONS, MAX_TODO_ITEMS } from "@nawah/contracts"
import {
  ATTACH_TABS,
  allowedAttachTabs,
  type AttachTab,
  directory,
  formatBytes,
  formatDuration,
  overLimit,
  sameId,
  whoOf,
} from "@nawah/client"
import { frosted } from "@nawah/ui"
import { Mount, type View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Attach, Model, Picked } from "../../app/model.ts"
import { t } from "../../i18n.ts"
import { WhoAvatar } from "../group/photo.ts"
import { draftTarget } from "../conversation/update.ts"
import { parseLocation, payloadOf } from "./attach.ts"
import { CIcon, type ContentIconName } from "./icons.ts"
import { DragSheet } from "./media.ts"

type H = Html.H<Message>

const TABS: Record<AttachTab, { readonly icon: ContentIconName; readonly label: Parameters<typeof t>[0] }> = {
  gallery: { icon: "gallery", label: "attach.gallery" },
  file: { icon: "file", label: "attach.file" },
  location: { icon: "pin", label: "attach.location" },
  poll: { icon: "poll", label: "attach.poll" },
  todo: { icon: "todo", label: "attach.todo" },
  contact: { icon: "contact", label: "attach.contact" },
  audio: { icon: "music", label: "attach.audio" },
}

const field =
  "h-10 w-full min-w-0 rounded-lg border border-[var(--rule)] bg-[var(--surface)] px-3 text-[15px] text-[var(--ink)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]"

const Input = (
  h: H,
  o: { label: string; value: string; on: (v: string) => Message; dir?: "ltr"; inputmode?: string },
) =>
  h.input
    .attrs({
      type: "text",
      "aria-label": o.label,
      placeholder: o.label,
      dir: o.dir ?? "auto",
      inputmode: o.inputmode,
    })
    .class(field)
    .value(o.value)
    .on("input", ({ value }) => o.on(value))
    // Enter mustn't submit the composer's form underneath.
    .on("keydown", (k) => (k.key === "Enter" ? Message.Ignored() : undefined), { preventDefault: true })

/** A drawn switch (shadcn's), never the system checkbox. */
const Toggle = (h: H, label: string, on: boolean, msg: Message) =>
  h.button
    .attrs({ type: "button", role: "switch", "aria-checked": on ? "true" : "false" })
    .class(
      "flex w-full items-center justify-between gap-3 rounded-lg px-1 py-2 text-start text-[15px] hover:bg-[var(--hover)]",
    )
    .on("click", msg)
    .children(
      h.span.children(label),
      h.span
        .attr("aria-hidden", "true")
        .class(
          "relative h-5 w-9 shrink-0 rounded-full transition-colors",
          on ? "bg-[var(--accent)]" : "bg-[var(--rule-strong)]",
        )
        .children(
          h.span.class(
            "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[inset-inline-start]",
            on ? "start-[18px]" : "start-0.5",
          ),
        ),
    )

const Section = (h: H, title: string) =>
  h.p.class("px-1 pt-2 pb-1 text-xs font-semibold text-[var(--accent)]").children(title)

/** The numbered select circle on a tile or row (Telegram): empty when not picked, the pick order when picked. */
const PickCircle = (h: H, a: Attach, p: Picked, onPhoto: boolean) => {
  const n = a.selected.findIndex((x) => x.key === p.key)
  return h.span
    .attr("aria-hidden", "true")
    .class(
      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold tabular-nums",
      n >= 0
        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
        : onPhoto
          ? "border-white bg-black/20"
          : "border-[var(--rule-strong)]",
    )
    .children(n >= 0 ? String(n + 1) : null)
}

const Tile = (h: H, a: Attach, p: Picked) => {
  const on = a.selected.some((x) => x.key === p.key)
  return h.button
    .key(p.key)
    .attrs({ type: "button", role: "checkbox", "aria-checked": on ? "true" : "false", "aria-label": p.name })
    .class("relative aspect-square overflow-hidden bg-[var(--surface-2)]")
    .on("click", Message.ToggledPicked({ key: p.key }))
    .children(
      p.kind === "video"
        ? h.video
            .attrs({ src: p.url, muted: "", playsinline: "", preload: "metadata" })
            .class("h-full w-full object-cover")
        : h.img.attrs({ src: p.url, alt: "", draggable: "false" }).class("h-full w-full object-cover"),
      on ? h.span.class("absolute inset-0 bg-black/15") : null,
      h.span.class("absolute end-1.5 top-1.5").children(PickCircle(h, a, p, true)),
      p.kind === "video" && p.durationMs !== null
        ? h.span
            .class(
              "absolute start-1.5 bottom-1.5 flex items-center gap-0.5 rounded-full bg-black/50 px-1.5 text-[11px] leading-5 text-white tabular-nums",
            )
            .children(CIcon(h, "play", 9), formatDuration(p.durationMs))
        : null,
    )
}

const ActionTile = (h: H, icon: ContentIconName, label: string, msg: Message, camera = false) =>
  h.button
    .attrs({ type: "button", "aria-label": label })
    .class(
      "relative flex aspect-square flex-col items-center justify-center gap-1.5 text-sm",
      camera
        ? "bg-[color-mix(in_srgb,#111318_88%,var(--accent))] text-white"
        : "bg-[var(--surface-2)] text-[var(--ink-2)] hover:bg-[var(--selected)]",
    )
    .on("click", msg)
    .children(CIcon(h, icon, camera ? 30 : 26), h.span.class("px-1 text-center text-xs leading-tight").children(label))

const Gallery = (h: H, model: Model, a: Attach) =>
  h.div.class("flex flex-col gap-2").children(
    h.div
      .attr("data-gallery", "")
      .class("grid grid-cols-3 gap-0.5 overflow-hidden rounded-xl")
      .children(
        model.mobile
          ? ActionTile(h, "camera", t("attach.camera"), Message.ClickedAttachPick({ source: "camera" }), true)
          : null,
        ActionTile(h, "gallery", t("attach.choosePhotos"), Message.ClickedAttachPick({ source: "gallery" })),
        a.pool.map((p) => Tile(h, a, p)),
      ),
    a.pool.length === 0 && !model.mobile
      ? h.p.class("px-1 text-center text-xs text-[var(--muted)]").children(t("attach.dropHint"))
      : null,
  )

/** The File and Audio tabs: a picker row, then the picked files with select circles. */
const Files = (h: H, a: Attach, source: "file" | "audio") =>
  h.div.class("flex flex-col").children(
    h.button
      .attr("type", "button")
      .class(
        "flex items-center gap-3 rounded-lg px-1 py-2 text-start text-[15px] font-medium text-[var(--accent)] hover:bg-[var(--hover)]",
      )
      .on("click", Message.ClickedAttachPick({ source }))
      .children(
        h.span
          .class("flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent-soft)]")
          .children(CIcon(h, source === "audio" ? "music" : "file", 20)),
        t(source === "audio" ? "attach.chooseAudio" : "attach.chooseFile"),
      ),
    a.pool.length > 0 ? Section(h, t("attach.picked")) : null,
    a.pool.map((p) =>
      h.button
        .key(p.key)
        .attrs({
          type: "button",
          role: "checkbox",
          "aria-checked": a.selected.some((x) => x.key === p.key) ? "true" : "false",
        })
        .class("flex items-center gap-3 rounded-lg px-1 py-2 text-start hover:bg-[var(--hover)]")
        .on("click", Message.ToggledPicked({ key: p.key }))
        .children(
          h.span
            .class(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--ink-2)]",
            )
            .children(CIcon(h, p.kind === "audio" ? "music" : "file", 20)),
          h.span
            .class("flex min-w-0 flex-1 flex-col")
            .children(
              h.span.attr("dir", "auto").class("truncate text-[15px]").children(p.name),
              h.span
                .class("text-xs text-[var(--muted)] tabular-nums")
                .children(
                  [formatBytes(p.size), p.durationMs !== null ? formatDuration(p.durationMs) : null]
                    .filter(Boolean)
                    .join(" · "),
                ),
            ),
          PickCircle(h, a, p, false),
        ),
    ),
  )

const LocationTab = (h: H, a: Attach) => {
  const l = a.location
  const point = parseLocation(l.latitude, l.longitude, l.link)
  return h.div.class("flex flex-col gap-2").children(
    h.button
      .attr("type", "button")
      .class(
        "flex items-center gap-3 rounded-lg px-1 py-2 text-start text-[15px] font-medium text-[var(--accent)] hover:bg-[var(--hover)] disabled:opacity-60",
      )
      .disabled(l.locating)
      .on("click", Message.ClickedLocate())
      .children(
        h.span
          .class(
            "flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent-soft)]",
            l.locating && "animate-pulse",
          )
          .children(CIcon(h, "locate", 20)),
        l.locating ? t("attach.locating") : t("attach.myLocation"),
      ),
    h.div.class("map-tile relative h-32 overflow-hidden rounded-xl border border-[var(--rule)]").children(
      point
        ? h.span
            .class(
              "absolute start-1/2 top-1/2 -translate-x-1/2 -translate-y-full text-[var(--danger)] rtl:translate-x-1/2",
            )
            .children(CIcon(h, "pin", 30))
        : h.span
            .class("absolute inset-0 flex items-center justify-center text-sm text-[var(--muted)]")
            .children(t("attach.noPoint")),
      point
        ? h.span
            .attr("dir", "ltr")
            .class("absolute start-2 bottom-2 rounded bg-[var(--bg)]/80 px-1.5 text-[11px] tabular-nums")
            .children(`${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`)
        : null,
    ),
    Section(h, t("attach.orEnter")),
    h.div.class("grid grid-cols-2 gap-2").children(
      Input(h, {
        label: t("attach.latitude"),
        value: l.latitude,
        dir: "ltr",
        inputmode: "decimal",
        on: (value) => Message.ChangedLocation({ field: "latitude", value }),
      }),
      Input(h, {
        label: t("attach.longitude"),
        value: l.longitude,
        dir: "ltr",
        inputmode: "decimal",
        on: (value) => Message.ChangedLocation({ field: "longitude", value }),
      }),
    ),
    Input(h, {
      label: t("attach.mapsLink"),
      value: l.link,
      dir: "ltr",
      on: (value) => Message.ChangedLocation({ field: "link", value }),
    }),
    Input(h, {
      label: t("attach.placeName"),
      value: l.title,
      on: (value) => Message.ChangedLocation({ field: "title", value }),
    }),
  )
}

const Rows = (
  h: H,
  o: {
    values: ReadonlyArray<string>
    label: (i: number) => string
    min: number
    max: number
    change: (index: number, value: string) => Message
    remove: (index: number) => Message
    add: Message
    addLabel: string
  },
) =>
  h.div.class("flex flex-col gap-2").children(
    o.values.map((v, i) =>
      h.div
        .key(String(i))
        .class("flex items-center gap-1")
        .children(
          Input(h, { label: o.label(i), value: v, on: (value) => o.change(i, value) }),
          o.values.length > o.min
            ? h.button
                .attrs({ type: "button", "aria-label": t("attach.remove"), title: t("attach.remove") })
                .class(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--danger)]",
                )
                .on("click", o.remove(i))
                .children(CIcon(h, "minus", 18))
            : null,
        ),
    ),
    o.values.length < o.max
      ? h.button
          .attrs({ type: "button", "data-add": "" })
          .class(
            "flex items-center gap-2 rounded-lg px-1 py-2 text-start text-[15px] font-medium text-[var(--accent)] hover:bg-[var(--hover)]",
          )
          .on("click", o.add)
          .children(CIcon(h, "plus", 18), o.addLabel)
      : null,
  )

const PollTab = (h: H, a: Attach) =>
  h.div.class("flex flex-col gap-2").children(
    Section(h, t("attach.question")),
    Input(h, {
      label: t("attach.askQuestion"),
      value: a.poll.question,
      on: (value) => Message.ChangedPollQuestion({ value }),
    }),
    Section(h, t("attach.options")),
    Rows(h, {
      values: a.poll.options,
      label: (i) => t("attach.option", { n: i + 1 }),
      min: 2,
      max: MAX_POLL_OPTIONS,
      change: (index, value) => Message.ChangedPollOption({ index, value }),
      remove: (index) => Message.RemovedPollOption({ index }),
      add: Message.AddedPollOption(),
      addLabel: t("attach.addOption"),
    }),
    h.div
      .class("mt-1 border-t border-[var(--rule)] pt-1")
      .children(
        Toggle(h, t("attach.anonymous"), a.poll.anonymous, Message.ToggledPollFlag({ flag: "anonymous" })),
        Toggle(h, t("attach.multiple"), a.poll.multiple, Message.ToggledPollFlag({ flag: "multiple" })),
      ),
  )

const TodoTab = (h: H, a: Attach) =>
  h.div.class("flex flex-col gap-2").children(
    Section(h, t("attach.title")),
    Input(h, { label: t("attach.todoTitle"), value: a.todo.title, on: (value) => Message.ChangedTodoTitle({ value }) }),
    Section(h, t("attach.items")),
    Rows(h, {
      values: a.todo.items,
      label: (i) => t("attach.item", { n: i + 1 }),
      min: 1,
      max: MAX_TODO_ITEMS,
      change: (index, value) => Message.ChangedTodoItem({ index, value }),
      remove: (index) => Message.RemovedTodoItem({ index }),
      add: Message.AddedTodoItem(),
      addLabel: t("attach.addItem"),
    }),
    h.div
      .class("mt-1 border-t border-[var(--rule)] pt-1")
      .children(Toggle(h, t("attach.othersCanMark"), a.todo.othersCanMark, Message.ToggledTodoOthers())),
  )

const ContactTab = (h: H, model: Model, a: Attach) => {
  const target = draftTarget(model, a.draftKey)
  const members = target ? (model.store.conversations[target.conversationId]?.members.people ?? []) : []
  const dir = directory(model.store)
  const q = a.contact.query.trim().toLowerCase()
  const people = members
    .map((p) => whoOf(dir, p.person.id))
    .filter((w) => !sameId(w.id, model.store.me?.person.id))
    .filter((w) => q === "" || w.name.toLowerCase().includes(q) || w.handle.toLowerCase().includes(q))
  return h.div.class("flex flex-col gap-1").children(
    Input(h, {
      label: t("attach.searchMembers"),
      value: a.contact.query,
      on: (value) => Message.ChangedContact({ field: "query", value }),
    }),
    people.length > 0 ? Section(h, t("attach.members")) : null,
    people.map((w) =>
      h.button
        .key(w.id)
        .attrs({ type: "button", "data-member": w.id })
        .class("flex items-center gap-3 rounded-lg px-1 py-1.5 text-start hover:bg-[var(--hover)]")
        .on("click", Message.PickedContactMember({ memberId: w.id }))
        .children(
          WhoAvatar(h, model, w, { size: 36 }),
          h.span
            .class("flex min-w-0 flex-col")
            .children(
              h.span.attr("dir", "auto").class("truncate text-[15px] font-medium").children(w.name),
              w.handle
                ? h.span.attrs({ dir: "ltr" }).class("text-xs text-[var(--muted)]").children(`@${w.handle}`)
                : null,
            ),
        ),
    ),
    Section(h, t("attach.newContact")),
    h.div.class("flex flex-col gap-2").children(
      Input(h, {
        label: t("attach.name"),
        value: a.contact.name,
        on: (value) => Message.ChangedContact({ field: "name", value }),
      }),
      Input(h, {
        label: t("attach.phone"),
        value: a.contact.phone,
        dir: "ltr",
        inputmode: "tel",
        on: (value) => Message.ChangedContact({ field: "phone", value }),
      }),
      Input(h, {
        label: t("attach.email"),
        value: a.contact.email,
        dir: "ltr",
        inputmode: "email",
        on: (value) => Message.ChangedContact({ field: "email", value }),
      }),
    ),
  )
}

/** The tabs, icon over label, scrolling sideways; the open one tinted. */
const TabBar = (h: H, a: Attach, tabs: ReadonlyArray<AttachTab>) =>
  h.div
    .attrs({ role: "tablist", "aria-label": t("attach.title.menu") })
    .class("no-scrollbar flex shrink-0 gap-1 overflow-x-auto px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]")
    .children(
      tabs.map((tab) => {
        const on = a.tab === tab
        return h.button
          .key(tab)
          .attrs({ type: "button", role: "tab", "aria-selected": on ? "true" : "false" })
          .class(
            "flex min-w-[56px] shrink-0 flex-col items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium whitespace-nowrap md:min-w-0 md:flex-1 md:px-0",
            on ? "text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--ink-2)]",
          )
          .on("click", Message.PickedAttachTab({ tab }))
          .children(
            h.span
              .class(
                "flex h-9 w-12 items-center justify-center rounded-full transition-colors",
                on && "bg-[var(--accent-soft)]",
              )
              .children(CIcon(h, TABS[tab].icon, 22)),
            t(TABS[tab].label),
          )
      }),
    )

/** With photos or files picked: the caption and a send button with the count (Telegram's send bar). */
const SendBar = (h: H, a: Attach) =>
  h.div
    .attr("data-send-bar", "")
    .class(
      "flex shrink-0 items-center gap-2 border-t border-[var(--rule)] px-3 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]",
    )
    .children(
      h.input
        .attrs({
          type: "text",
          "aria-label": t("attach.caption"),
          placeholder: t("attach.caption"),
          dir: "auto",
          maxlength: String(MAX_BODY),
        })
        .class(
          "h-11 min-w-0 flex-1 rounded-full border border-[var(--rule)] bg-[var(--surface)] px-4 text-[15px] outline-none focus:border-[var(--accent)]",
        )
        .value(a.caption)
        .on("input", ({ value }) => Message.ChangedCaption({ value }))
        .on("keydown", (k) => (k.key === "Enter" && !k.composing ? Message.SentAttach() : undefined), {
          preventDefault: true,
        }),
      h.button
        .attrs({ type: "button", "aria-label": t("attach.sendCount", { count: a.selected.length }) })
        .disabled(overLimit(a.caption))
        .class(
          "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)]",
        )
        .on("click", Message.SentAttach())
        .children(
          CIcon(h, "send", 18),
          h.span
            .class(
              "absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[var(--bg)] bg-[var(--accent)] px-1 text-[11px] font-semibold tabular-nums",
            )
            .children(String(a.selected.length)),
        ),
    )

const SendButton = (h: H, ready: boolean) =>
  h.div
    .class("shrink-0 border-t border-[var(--rule)] px-3 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]")
    .children(
      h.button
        .attrs({ type: "button", "data-send": "" })
        .class(
          "h-11 w-full rounded-full bg-[var(--accent)] text-[15px] font-semibold text-[var(--accent-ink)] disabled:opacity-40",
        )
        .disabled(!ready)
        .on("click", Message.SentAttach())
        .children(t("attach.send")),
    )

/** The attach menu for the composer under `draftKey`, or nothing while it's closed. */
export const AttachPanel = (h: H, model: Model, draftKey: string) => {
  const a = model.ui.attach
  // The tabs this room allows: media needs AttachMedia, polls and to-do lists CreatePolls.
  const target = draftTarget(model, draftKey)
  const tabs = target ? allowedAttachTabs(model.store, target.conversationId) : ATTACH_TABS
  if (!a || a.draftKey !== draftKey) return null
  const phone = model.mobile
  const picking = a.tab === "gallery" || a.tab === "file" || a.tab === "audio"
  const ready = payloadOf(a, null) !== null
  const body = (() => {
    switch (a.tab) {
      case "gallery":
        return Gallery(h, model, a)
      case "file":
        return Files(h, a, "file")
      case "audio":
        return Files(h, a, "audio")
      case "location":
        return LocationTab(h, a)
      case "poll":
        return PollTab(h, a)
      case "todo":
        return TodoTab(h, a)
      case "contact":
        return ContactTab(h, model, a)
    }
  })()
  const footer: View.Input<Message> = picking
    ? a.selected.length > 0
      ? SendBar(h, a)
      : TabBar(h, a, tabs)
    : [SendButton(h, ready), TabBar(h, a, tabs)]
  const title = h.div.class("flex shrink-0 items-center gap-1 px-2 pt-1").children(
    h.button
      .attrs({ type: "button", "aria-label": t("common.close"), title: t("common.close") })
      .class("flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--hover)]")
      .on("click", Message.ClosedAttach())
      .children(CIcon(h, "close", 20)),
    h.span
      .class("flex items-center gap-1 text-[17px] font-semibold")
      .children(t(TABS[a.tab].label), a.tab === "gallery" && phone ? CIcon(h, "chevronDown", 16) : null),
    picking && a.selected.length > 0
      ? h.span
          .class("ms-auto pe-3 text-sm text-[var(--muted)]")
          .children(t("attach.selected", { count: a.selected.length, max: MAX_ALBUM }))
      : null,
  )
  const content: Array<View.Input<Message>> = [
    phone
      ? h.div
          .attr("data-grip", "")
          .class("flex shrink-0 cursor-grab touch-none justify-center pt-2 pb-1")
          .onMount(
            DragSheet({}).pipe(
              Mount.map((d) =>
                d === "up"
                  ? Message.ExpandedAttach({ expanded: true })
                  : a.expanded
                    ? Message.ExpandedAttach({ expanded: false })
                    : Message.ClosedAttach(),
              ),
            ),
          )
          .children(h.span.class("h-1 w-10 rounded-full bg-[var(--rule-strong)]"))
      : null,
    !phone || a.expanded || !picking ? title : null,
    a.error
      ? h.p
          .attr("role", "alert")
          .class("mx-3 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]")
          .children(a.error)
      : null,
    h.div.class("min-h-0 flex-1 overflow-y-auto px-2 pb-2", phone && "px-1.5").children(body),
    footer,
  ]
  return phone
    ? [
        h.div.class("fixed inset-0 z-40 bg-black/40").on("click", Message.ClosedAttach()),
        h.div
          .attrs({
            role: "dialog",
            "aria-modal": "true",
            "aria-label": t("attach.title.menu"),
            "data-attach-sheet": "",
          })
          .class(
            "fixed inset-x-0 bottom-0 z-50 flex flex-col bg-[var(--bg)] text-[var(--ink)] shadow-[var(--shadow)] transition-[height,border-radius] duration-200",
            a.expanded ? "h-dvh rounded-none" : "h-[62dvh] rounded-t-2xl",
          )
          .children(...content),
      ]
    : [
        h.div.class("fixed inset-0 z-10").on("click", Message.ClosedAttach()),
        h.div
          .attrs({ role: "dialog", "aria-label": t("attach.title.menu"), "data-attach-popover": "" })
          .class(
            "absolute start-3 bottom-full z-30 mb-2 flex h-[min(520px,70vh)] w-[min(440px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl text-[var(--ink)]",
            frosted,
            "bg-[var(--bg)]",
          )
          .children(...content),
      ]
}

/** While holding the mic: the time and "slide to cancel" over the composer (Telegram). */
export const RecordingStrip = (h: H, model: Model, draftKey: string) => {
  const r = model.ui.recording
  if (!r || r.draftKey !== draftKey) return null
  return h.div
    .attrs({ role: "status", "aria-live": "polite", "data-recording": "" })
    .class(
      "glass pointer-events-none absolute inset-y-0 start-3 end-[64px] z-20 flex items-center gap-3 rounded-3xl px-4",
    )
    .children(
      h.span.class("h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--danger)]"),
      h.span.class("text-[15px] tabular-nums").children(formatDuration(r.ms)),
      h.span
        .class("ms-auto flex items-center gap-1 text-sm", r.cancelling ? "text-[var(--danger)]" : "text-[var(--muted)]")
        .children(CIcon(h, "chevronLeft", 14), r.cancelling ? t("voice.releaseToCancel") : t("voice.slideToCancel")),
    )
}

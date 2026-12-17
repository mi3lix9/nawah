// Search in the top bar: one conversation's messages (`messages.search`, thread replies included), newest first.
import type { Message as ChatMessage } from "@nawah/contracts"
import { messageText } from "@nawah/client"
import { Icon, IconButton } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { directory, openConversationId, rowTime, whoOf } from "../../app/select.ts"
import { WhoAvatar } from "../group/photo.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

/** Text split around every case-insensitive hit of `query`, for <mark>. */
export const splitHits = (
  text: string,
  query: string,
): ReadonlyArray<{ readonly text: string; readonly hit: boolean }> => {
  const q = query.trim().toLowerCase()
  if (!q) return [{ text, hit: false }]
  const out: Array<{ text: string; hit: boolean }> = []
  const lower = text.toLowerCase()
  let at = 0
  for (let i = lower.indexOf(q); i !== -1; i = lower.indexOf(q, at)) {
    if (i > at) out.push({ text: text.slice(at, i), hit: false })
    out.push({ text: text.slice(i, i + q.length), hit: true })
    at = i + q.length
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false })
  return out
}

/** A one-line snippet that starts near the first hit, so the match is in view. */
export const snippet = (body: string, query: string, room = 40) => {
  const flat = body.replace(/\s+/g, " ").trim()
  const i = flat.toLowerCase().indexOf(query.trim().toLowerCase())
  return i > room ? `…${flat.slice(i - room)}` : flat
}

const placeholder = (model: Model) => {
  const id = openConversationId(model)
  const c = id ? model.store.conversations[id]?.conversation : undefined
  const room =
    c?.kind === "room" && c.groupId
      ? model.store.groups[c.groupId]?.rooms.find((r) => r.room.conversationId === c.id)?.room
      : undefined
  return room ? t("search.room", { room: room.name }) : t("search.chat")
}

const Result = (h: H, model: Model, m: ChatMessage, query: string) => {
  const who = whoOf(directory(model.store), m.authorId)
  const inThread = m.threadRootId !== null && !m.alsoSentToRoom
  return h.li.children(
    h.button
      .attrs({ type: "button", "data-result": m.id })
      .class("flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-start hover:bg-[var(--hover)]")
      .on("click", Message.ClickedSearchResult({ messageId: m.id }))
      .children(
        WhoAvatar(h, model, who, { size: 28 }),
        h.span.class("min-w-0 flex-1").children(
          h.span
            .class("flex items-baseline gap-2")
            .children(
              h.span.attr("dir", "auto").class("truncate text-sm font-medium").children(who.name),
              h.span.class("shrink-0 text-xs text-[var(--muted)]").children(rowTime(m.createdAt, Date.now())),
              inThread
                ? h.span
                    .class("ms-auto inline-flex shrink-0 items-center gap-1 text-xs text-[var(--muted)]")
                    .children(Icon(h, "thread", 12), t("search.inThread"))
                : null,
            ),
          h.span
            .attr("dir", "auto")
            .class("line-clamp-2 text-sm text-[var(--ink-2)]")
            .children(
              splitHits(snippet(messageText(m), query), query).map((p) =>
                p.hit
                  ? h.mark.class("rounded-sm bg-[var(--accent-soft)] px-0.5 text-[var(--ink)]").children(p.text)
                  : p.text,
              ),
            ),
        ),
      ),
  )
}

const Results = (h: H, model: Model) => {
  const s = model.ui.search
  if (!s || !s.open || s.query.trim().length < 2) return null
  const body =
    s.results === null
      ? h.p
          .attr("role", "status")
          .class("px-3 py-6 text-center text-sm text-[var(--muted)]")
          .children(t("search.searching"))
      : s.results.length === 0
        ? h.p
            .attr("role", "status")
            .class("px-3 py-6 text-center text-sm text-[var(--muted)]")
            .children(t("search.none", { query: s.query.trim() }))
        : h.ul.class("p-1").children(s.results.map((m) => Result(h, model, m, s.query)))
  return h.div
    .attrs({ role: "region", "aria-label": t("search.results"), "data-search-results": "" })
    .class(
      "enter-rise absolute top-[calc(100%+6px)] end-0 z-40 max-h-[min(480px,70vh)] w-[min(420px,calc(100vw-24px))] overflow-y-auto rounded-lg border border-[var(--rule)] bg-[var(--bg)] shadow-[var(--shadow)] max-md:fixed max-md:inset-x-3 max-md:top-[60px] max-md:w-auto",
    )
    .children(
      s.results && s.results.length > 0
        ? h.p
            .class("px-3 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide text-[var(--muted)] uppercase")
            .children(t("search.count", { count: s.results.length }))
        : null,
      body,
    )
}

/**
 * The top bar's search: a field on desktop; on phones an icon that opens the field over the title.
 * Only for a conversation that's open; Enter jumps to the newest hit, Escape closes.
 */
export const SearchField = (h: H, model: Model) => {
  const id = openConversationId(model)
  if (!id) return null
  const s = model.ui.search?.conversationId === id ? model.ui.search : null
  if (model.mobile && !s) {
    return IconButton(h, { label: placeholder(model), icon: "search", size: 20 }).on("click", Message.OpenedSearch())
  }
  const label = placeholder(model)
  const showing = s !== null && s.open && s.query.trim().length >= 2
  return [
    // A click anywhere else closes the results; they stay a click away on the field.
    showing
      ? h.div.attr("data-search-scrim", "").class("fixed inset-0 z-20").on("click", Message.ClosedSearch())
      : null,
    h.div
      .class(
        "relative z-30 shrink-0 max-md:absolute max-md:inset-0 max-md:z-30 max-md:flex max-md:items-center max-md:gap-1 max-md:bg-[var(--bg)] max-md:px-2",
      )
      .children(
        model.mobile
          ? IconButton(h, { label: t("common.back"), icon: "back" }).on("click", Message.ClosedSearch())
          : null,
        h.form
          .attr("role", "search")
          .class("relative flex-1")
          .on(
            "submit",
            () => {
              const first = s?.results?.[0]
              return first ? Message.ClickedSearchResult({ messageId: first.id }) : Message.Ignored()
            },
            { preventDefault: true },
          )
          .children(
            h.span
              .class("pointer-events-none absolute inset-y-0 start-3 flex items-center text-[var(--muted)]")
              .children(Icon(h, "search", 15)),
            h.input
              .attrs({
                type: "search",
                "aria-label": label,
                placeholder: label,
                autocomplete: "off",
                enterkeyhint: "search",
                maxlength: "100",
                "data-search-field": "",
                autofocus: model.mobile ? "" : undefined,
              })
              .class(
                "h-8 w-56 rounded-lg border border-[var(--rule)] bg-[var(--surface-2)] ps-9 pe-4 text-sm shadow-xs outline-none transition-[width,background-color] placeholder:text-[var(--muted)] focus:w-72 focus:border-[var(--rule-strong)] focus:bg-[var(--bg)] focus:ring-2 focus:ring-[var(--accent-soft)] max-lg:w-44 max-lg:focus:w-60 max-md:h-9 max-md:w-full max-md:focus:w-full",
              )
              .value(s?.query ?? "")
              .on("focus", Message.OpenedSearch())
              .on("input", ({ value }) => Message.ChangedSearch({ value })),
          ),
        Results(h, model),
      ),
  ]
}

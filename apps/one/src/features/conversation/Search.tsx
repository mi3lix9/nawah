// Port of apps/web/src/features/conversation/search.ts: search in the top bar, one conversation's messages
// (`messages.search`, thread replies included), newest first.
import { directory, messageText, rowTime, whoOf } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { useEffect } from "react"
import { useMobile } from "../../app/mobile.ts"
import { openThread } from "../../app/nav.ts"
import { getUi, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Icon, IconButton, useToast } from "../../ui/index.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { loadUntil } from "./load.ts"
import { revealMessage } from "./reveal.ts"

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

const open = (conversationId: string) => {
  const s = getUi().search
  setUi({
    search:
      s?.conversationId === conversationId
        ? { ...s, open: true }
        : { conversationId, query: "", results: null, open: true },
  })
}
/** Phones close the field; desktop keeps the words and hides the results. */
const close = (mobile: boolean) => setUi((u) => ({ search: mobile || !u.search ? null : { ...u.search, open: false } }))

/** Runs the search 200 ms after the words settle; later words win. */
const useSearchResults = (conversationId: string) => {
  const session = useSession()
  const toast = useToast()
  const query = useUi((u) => (u.search?.conversationId === conversationId ? u.search.query.trim() : ""))
  useEffect(() => {
    if (query.length < 2) return
    const timer = setTimeout(() => {
      session.call("messages.search", { conversationId: conversationId as never, query, limit: 20 }).then(
        (results) =>
          setUi((u) =>
            u.search?.conversationId === conversationId && u.search.query.trim() === query
              ? { search: { ...u.search, results } }
              : {},
          ),
        (e: Error) => toast(e.message),
      )
    }, 200)
    return () => clearTimeout(timer)
  }, [session, conversationId, query])
}

/** A thread reply opens its thread; a main-flow message scrolls into view, loading older pages to reach it. */
const useGoToResult = (mobile: boolean) => {
  const session = useSession()
  return (m: ChatMessage) => {
    setUi((u) => ({ search: mobile || !u.search ? null : { ...u.search, open: false } }))
    if (m.threadRootId !== null && !m.alsoSentToRoom) {
      openThread(m.threadRootId)
      void revealMessage(m.id, "thread")
      return
    }
    if (mobile) setUi({ threadRootId: null })
    const loaded = (session.getState().store.messages[m.conversationId] ?? []).some((x) => x.id === m.id)
    void (loaded ? Promise.resolve() : loadUntil(session, m.conversationId, m.seq)).then(() =>
      revealMessage(m.id, "main"),
    )
  }
}

const Result = ({ m, query, onPick }: { m: ChatMessage; query: string; onPick: () => void }) => {
  const { store } = useSessionState()
  const who = whoOf(directory(store), m.authorId)
  const inThread = m.threadRootId !== null && !m.alsoSentToRoom
  return (
    <li>
      <button
        type="button"
        data-result={m.id}
        className="flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-start hover:bg-[var(--hover)]"
        onClick={onPick}
      >
        <WhoAvatar who={who} size={28} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span dir="auto" className="truncate text-sm font-medium">
              {who.name}
            </span>
            <span className="shrink-0 text-xs text-[var(--muted)]">{rowTime(m.createdAt, Date.now())}</span>
            {inThread ? (
              <span className="ms-auto inline-flex shrink-0 items-center gap-1 text-xs text-[var(--muted)]">
                <Icon name="thread" size={12} />
                {t("search.inThread")}
              </span>
            ) : null}
          </span>
          <span dir="auto" className="line-clamp-2 text-sm text-[var(--ink-2)]">
            {splitHits(snippet(messageText(m), query), query).map((p, i) =>
              p.hit ? (
                <mark key={i} className="rounded-sm bg-[var(--accent-soft)] px-0.5 text-[var(--ink)]">
                  {p.text}
                </mark>
              ) : (
                p.text
              ),
            )}
          </span>
        </span>
      </button>
    </li>
  )
}

/**
 * The top bar's search: a field on desktop; on phones an icon that opens the field over the title.
 * Enter jumps to the newest hit, Escape closes.
 */
export const SearchField = ({ conversationId, label }: { conversationId: string; label: string }) => {
  const mobile = useMobile()
  const search = useUi((u) => (u.search?.conversationId === conversationId ? u.search : null))
  const go = useGoToResult(mobile)
  useSearchResults(conversationId)
  if (mobile && !search)
    return <IconButton label={label} icon="search" size={20} onClick={() => open(conversationId)} />
  const showing = search !== null && search.open && search.query.trim().length >= 2
  const q = search?.query.trim() ?? ""
  return (
    <>
      {/* A click anywhere else closes the results; they stay a click away on the field. */}
      {showing ? <div data-search-scrim="" className="fixed inset-0 z-20" onClick={() => close(mobile)} /> : null}
      <div className="relative z-30 shrink-0 max-md:absolute max-md:inset-0 max-md:z-30 max-md:flex max-md:items-center max-md:gap-1 max-md:bg-[var(--bg)] max-md:px-2">
        {mobile ? <IconButton label={t("common.back")} icon="back" onClick={() => close(mobile)} /> : null}
        <form
          role="search"
          className="relative flex-1"
          onSubmit={(e) => {
            e.preventDefault()
            const first = search?.results?.[0]
            if (first) go(first)
          }}
        >
          <input
            type="search"
            aria-label={label}
            placeholder={label}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={100}
            data-search-field=""
            autoFocus={mobile}
            className="h-8 w-56 rounded-lg border border-[var(--rule)] bg-[var(--surface-2)] ps-9 pe-4 text-sm shadow-xs outline-none transition-[width,background-color] placeholder:text-[var(--muted)] focus:w-72 focus:border-[var(--rule-strong)] focus:bg-[var(--bg)] focus:ring-2 focus:ring-[var(--accent-soft)] max-lg:w-44 max-lg:focus:w-60 max-md:h-9 max-md:w-full max-md:focus:w-full"
            value={search?.query ?? ""}
            onFocus={() => open(conversationId)}
            onKeyDown={(k) => k.key === "Escape" && close(mobile)}
            onChange={(e) =>
              setUi({ search: { conversationId, query: e.currentTarget.value, results: null, open: true } })
            }
          />
          {/* After the field, so native (which paints in document order) draws it on top. */}
          <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-[var(--muted)]">
            <Icon name="search" size={15} />
          </span>
        </form>
        {showing ? (
          <div
            role="region"
            aria-label={t("search.results")}
            data-search-results=""
            className="enter-rise absolute top-[calc(100%+6px)] end-0 z-40 max-h-[min(480px,70vh)] w-[min(420px,calc(100vw-24px))] overflow-y-auto rounded-lg border border-[var(--rule)] bg-[var(--bg)] shadow-[var(--shadow)] max-md:fixed max-md:inset-x-3 max-md:top-[60px] max-md:w-auto"
          >
            {search.results && search.results.length > 0 ? (
              <p className="px-3 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide text-[var(--muted)] uppercase">
                {t("search.count", { count: search.results.length })}
              </p>
            ) : null}
            {search.results === null ? (
              <p role="status" className="px-3 py-6 text-center text-sm text-[var(--muted)]">
                {t("search.searching")}
              </p>
            ) : search.results.length === 0 ? (
              <p role="status" className="px-3 py-6 text-center text-sm text-[var(--muted)]">
                {t("search.none", { query: q })}
              </p>
            ) : (
              <ul className="p-1">
                {search.results.map((m) => (
                  <Result key={m.id} m={m} query={search.query} onPick={() => go(m)} />
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    </>
  )
}

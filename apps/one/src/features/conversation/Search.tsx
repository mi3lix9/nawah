// Search in a conversation (`messages.search`, Threads included), newest first.
import { directory, messageText, rowTime, whoOf } from "@nawah/client"
import type { Message as ChatMessage } from "@nawah/contracts"
import { useEffect } from "react"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, IconButton, KeepLive, SearchPill, SkeletonRows, useDismiss, useToast } from "../../ui/index.ts"
import { pressRow, ringInside } from "../../ui/press.ts"
import { WhoAvatar } from "../shell/avatars.tsx"
import { Places, usePlaces } from "../shell/Places.tsx"
import { jumpToMessage } from "./jump.ts"
import { BarGlass } from "./topbar.tsx"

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

const open = (conversationId: string) => setUi({ search: { conversationId, query: "", results: null, open: true } })
const close = () => setUi({ search: null })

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
const useGoToResult = () => {
  const session = useSession()
  return (m: ChatMessage) => {
    close()
    jumpToMessage(session, m.alsoSentToRoom ? { ...m, threadRootId: null } : m)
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
        className={cn("flex min-h-13 w-full items-start gap-3 px-3 py-2 text-start text-ink", pressRow, ringInside)}
        onClick={onPick}
      >
        <WhoAvatar who={who} size={36} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline gap-2">
            <span dir="auto" className="min-w-0 flex-1 truncate text-sub font-semibold">
              {who.name}
            </span>
            {inThread ? <span className="shrink-0 text-meta text-muted">{t("search.inThread")}</span> : null}
            <span className="shrink-0 text-meta text-muted">{rowTime(m.createdAt, Date.now())}</span>
          </span>
          <span dir="auto" className="line-clamp-2 text-sub wrap-anywhere text-ink-2">
            {splitHits(snippet(messageText(m), query), query).map((p, i) =>
              p.hit ? (
                <mark key={i} className="bg-transparent font-semibold text-accent-text">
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

/** Search in this conversation, in the top bar's place: the field, and what it finds under it. Enter goes to the newest
 *  one, Escape or Back closes. */
export const SearchBar = ({ conversationId, label }: { conversationId: string; label: string }) => {
  const search = useUi((u) => (u.search?.conversationId === conversationId ? u.search : null))
  const go = useGoToResult()
  useSearchResults(conversationId)
  useDismiss(close)
  const q = search?.query.trim() ?? ""
  // The chat list isn't beside it: from here it is one press to another chat or Room.
  const places = usePlaces(conversationId, q)
  return (
    <>
      <BarGlass>
        <IconButton label={t("common.back")} icon="back" className="text-ink" onClick={close} />
        <form
          role="search"
          className="min-w-0 flex-1 pe-1"
          onSubmit={(e) => {
            e.preventDefault()
            const first = search?.results?.[0]
            if (first) go(first)
          }}
        >
          <SearchPill
            label={label}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={100}
            data-search-field=""
            // oxlint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            value={search?.query ?? ""}
            onChange={(query) => setUi({ search: { conversationId, query, results: null, open: true } })}
          />
        </form>
      </BarGlass>
      {q.length >= 2 || places.length > 0 ? (
        <div
          role="region"
          aria-label={t("search.results")}
          data-search-results=""
          className="relative mx-2 max-h-96 overflow-y-auto overscroll-contain rounded-card bg-bg py-1 shadow-(--shadow)"
        >
          <KeepLive />
          {places.length > 0 ? <Places places={places} query={q} onGo={close} /> : null}
          {q.length < 2 ? null : !search?.results ? (
            <SkeletonRows label={t("search.searching")} rows={3} photo />
          ) : search.results.length === 0 ? (
            <p role="status" className="m-0 px-4 py-6 text-center text-sub text-muted">
              {t("search.none", { query: q })}
            </p>
          ) : (
            <>
              <p role="status" className="m-0 px-3 pt-2 pb-1 text-meta font-semibold text-muted">
                {t("search.count", { count: search.results.length })}
              </p>
              <ul className="m-0 flex list-none flex-col p-0">
                {search.results.map((m) => (
                  <Result key={m.id} m={m} query={q} onPick={() => go(m)} />
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}
    </>
  )
}
SearchBar.Button = ({ conversationId, label }: { conversationId: string; label: string }) => (
  <IconButton label={label} icon="search" className="text-ink" onClick={() => open(conversationId)} />
)
/** Opens it from a menu. */
export const openSearch = open

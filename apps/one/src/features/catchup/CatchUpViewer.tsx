// Going through what is new, one conversation at a time. It never moves on by itself: Next, or a reply, marks the
// conversation as read; Keep unread, going back and closing don't.
import {
  applyLive,
  blockedPartner,
  canIn,
  catchUp,
  type CatchUpPage,
  catchUpPages,
  eachFew,
  homeRowTitle,
  isFromBlocked,
  newCount,
  overLimit,
  sameId,
  spansOf,
  type Store,
} from "@nawah/client"
import { MAX_BODY, type Message } from "@nawah/contracts"
import { dirOf, locale } from "@nawah/ui/i18n"
import { Link } from "one"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { useMobile } from "../../app/layout.ts"
import { navigate, type Side, useAddress, withSide } from "../../app/nav.ts"
import { Wallpaper } from "../../app/Pane.tsx"
import { getUi, setDraft, setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Empty, Failed, Icon, IconButton, KeepLive, press, Skeleton, useToast } from "../../ui/index.ts"
import { Parts } from "../../ui/Parts.tsx"
import { Surface } from "../../ui/Surface.tsx"
import { word } from "../../ui/words.ts"
import { isAutomationPill } from "../agents/AutomationPill.tsx"
import { VisibilityStrip } from "../agents/VisibilityStrip.tsx"
import { isBotThreads } from "../bot/mode.ts"
import { askRefused, holds } from "../consent/ask.ts"
import { draftLink, resolveDraft, threadKey } from "../conversation/composer/send.ts"
import { messageRows } from "../conversation/MessageList.tsx"
import { Glance } from "../conversation/message/glance.ts"
import { TalkWidth } from "../conversation/message/room.ts"
import { shownMessages } from "../conversation/onScreen.ts"
import { useWidth } from "../conversation/useHeight.ts"
import { closeCatchUp, hrefOfPage, roomOf } from "./data.ts"
import { loadGroup, loadPage, markRead, unloaded } from "./load.ts"
import { ChatPhoto, RoomPhoto } from "./photo.tsx"
import { goBack, goOn, keepUnread, type PageState, replied, START, withKept } from "./progress.ts"

const web = process.env.ONE_PLATFORM === "web"

export const CatchUpViewer = () => {
  const asked = useUi((u) => u.catchUp)
  // On its way out it shows what it showed.
  const last = useRef(asked)
  if (asked) last.current = asked
  return last.current ? <Viewer key={last.current.n} from={last.current.from} open={asked !== null} /> : null
}

/**
 * The pages, fixed as it opens: what arrives meanwhile waits in the row. Another Group's Rooms may have to load first;
 * `missed` is how many Groups didn't, which stay unread. It fails only with nothing to show.
 */
const usePages = (from: string | null) => {
  const session = useSession()
  const [state, setState] = useState<{ pages: ReadonlyArray<CatchUpPage> | null; missed: number; failed: boolean }>(
    () => {
      const items = catchUp(session.getState().store, Date.now())
      return { pages: unloaded(items).length === 0 ? catchUpPages(items, from) : null, missed: 0, failed: false }
    },
  )
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (state.pages) return
    let live = true
    const missing = unloaded(catchUp(session.getState().store, Date.now()))
    void eachFew(missing, (id) => loadGroup(session, id)).then(() => {
      if (!live) return
      const items = catchUp(session.getState().store, Date.now())
      const pages = catchUpPages(items, from)
      const missed = unloaded(items).length
      const failed = pages.length === 0 && missed > 0
      setState({ pages: failed ? null : pages, missed, failed })
    })
    return () => {
      live = false
    }
  }, [tries])
  const retry = () => {
    setState({ pages: null, missed: 0, failed: false })
    setTries((n) => n + 1)
  }
  return { ...state, retry }
}

/** A page's messages: here already or loaded now, and again when asked or when the connection is back. */
const useLoaded = (page: CatchUpPage | undefined) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const id = page?.conversationId
  const [answer, setAnswer] = useState<{ readonly id: string; readonly said: PageState } | null>(null)
  const [tries, setTries] = useState(0)
  const online = connection === "online"
  useEffect(() => {
    if (id === undefined) return
    let live = true
    const say = (said: PageState) => live && setAnswer({ id, said })
    loadPage(session, id).then(
      () => say("ready"),
      (e: { _tag?: string }) => say(e._tag === "NotFound" || e._tag === "Forbidden" ? "gone" : "failed"),
    )
    return () => {
      live = false
    }
  }, [session, id, tries, online])
  const said = answer?.id === id ? answer?.said : undefined
  const here = id !== undefined && store.conversations[id] !== undefined && store.messages[id] !== undefined
  const had = useRef<string | null>(null)
  if (here) had.current = id
  const state: PageState =
    said === "gone" || (!here && had.current === id)
      ? "gone"
      : here
        ? "ready"
        : said === "failed"
          ? "failed"
          : "loading"
  return {
    state,
    retry: () => {
      setAnswer(null)
      setTries((n) => n + 1)
    },
  }
}

const Viewer = ({ from, open }: { from: string | null; open: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const docked = useMobile()
  const { pages, missed, failed, retry } = usePages(from)
  const [progress, setProgress] = useState(START)
  const { at } = progress
  const kept = progress.kept.size + missed
  const page = pages?.[at]
  const ended = pages !== null && page === undefined
  const loaded = useLoaded(page)
  /** Up to where each was read when its page first opened: what is new stays on it once it is marked. */
  const since = useRef(new Map<string, number>())
  const id = page?.conversationId
  const readSeq = id === undefined ? undefined : store.conversations[id]?.lastReadSeq
  if (id !== undefined && readSeq !== undefined && !since.current.has(id)) since.current.set(id, readSeq)
  const seq = id === undefined ? undefined : since.current.get(id)
  const list = id === undefined ? undefined : store.messages[id]
  const goneIds = useUi((u) => u.goneIds)
  const shown = useMemo(
    () => (list && seq !== undefined ? shownMessages(list, goneIds).filter((m) => m.seq > seq) : []),
    [list, seq, goneIds],
  )

  // Something in it led elsewhere (a profile's chat, a #tag, a Room's name): that is what shows.
  const { path, side } = useAddress()
  const address = withSide(path, side)
  const finding = useUi((u) => u.find !== null)
  const began = useRef({ address, finding })
  useEffect(() => {
    if (open && (began.current.address !== address || began.current.finding !== finding)) closeCatchUp()
  }, [address, finding])

  const name = page ? nameOf(store, page) : ""
  const mark = (which: string, to: number) =>
    void markRead(session, which, to).catch(() => {
      setProgress((p) => withKept(p, which, true))
      toast(t("catch.notRead", { name: iso(name) }))
    })
  const next = () => {
    if (!page) return
    const { to, marks } = goOn(progress, page.conversationId, loaded.state)
    setProgress(to)
    if (marks) mark(page.conversationId, list?.at(-1)?.seq ?? 0)
  }
  const back = () => setProgress(goBack)

  const leave = (beside: Side | null) => {
    if (!page) return
    const href = hrefOfPage(store, page)
    closeCatchUp()
    void navigate(withSide(href, beside))
  }

  const onKeyDown = (e: { key: string; preventDefault: () => void }) => {
    const press = e as unknown as {
      target: unknown
      repeat: boolean
      altKey: boolean
      ctrlKey: boolean
      metaKey: boolean
    }
    const el = press.target as { closest?: (s: string) => unknown } | null
    if (press.altKey || press.ctrlKey || press.metaKey) return
    if (!["ArrowLeft", "ArrowRight", "Enter", " "].includes(e.key)) return
    if (el?.closest?.("input, textarea, audio, video, [role=slider], [role=radiogroup], [contenteditable=true]")) return
    // A key held down would read one conversation after another, on the button too.
    if (press.repeat) return e.preventDefault()
    if (e.key === "Enter" || e.key === " ") return
    e.preventDefault()
    if ((e.key === "ArrowRight") !== (dirOf(locale()) === "rtl")) next()
    else back()
  }

  const news = page && loaded.state === "ready" ? newCount(store, page.conversationId, seq) : null
  const where = page ? whereOf(store, page, news) : ""
  const position = pages ? t("sto.position", { at: Math.min(at + 1, pages.length), count: pages.length }) : ""

  const head = (
    <div className="flex shrink-0 flex-col gap-1 px-2 pt-3 pb-1">
      {pages && pages.length > 0 ? <Bars count={pages.length} at={at} /> : null}
      <div className="flex min-h-hit items-center gap-1">
        {page && loaded.state !== "gone" ? (
          <Link href={hrefOfPage(store, page) as never} asChild>
            <a
              href={hrefOfPage(store, page)}
              aria-label={`${t("catch.open", { name })}, ${where}`}
              className={cn("flex min-h-hit min-w-0 flex-1 items-center gap-2.5 rounded-control px-1 text-ink", press)}
              onClick={closeCatchUp}
            >
              <PagePhoto store={store} page={page} />
              <span className="flex min-w-0 flex-1 flex-col text-start">
                <span className="flex min-w-0 items-center gap-0.5">
                  <b dir="auto" className="truncate text-name leading-tight font-semibold">
                    {name}
                  </b>
                  <Icon name="chevronRight" size={16} className="shrink-0 text-muted rtl:-scale-x-100" />
                </span>
                <Parts text={where} className="text-meta leading-tight text-muted" />
              </span>
            </a>
          </Link>
        ) : (
          <span className="flex-1" />
        )}
        {at > 0 && page ? (
          <IconButton label={t("sto.prev")} icon="chevronLeft" className="rtl:-scale-x-100" onClick={back} />
        ) : null}
        <IconButton label={word("close")} icon="close" onClick={closeCatchUp} />
      </div>
    </div>
  )

  const foot = !pages ? null : (
    <div className="flex flex-col gap-2 p-3 short:flex-row short:items-end short:py-1.5">
      {page && loaded.state === "ready" ? (
        <Reply
          key={page.conversationId}
          conversationId={page.conversationId}
          name={name}
          newest={shown.at(-1)}
          onSent={(m) => {
            setProgress((p) => replied(p, page.conversationId, at))
            mark(page.conversationId, m.seq)
          }}
        />
      ) : null}
      <div className="flex gap-2 short:min-w-0 short:flex-1">
        {page && loaded.state !== "gone" ? (
          <Button wide className="flex-1" onClick={() => setProgress(keepUnread(progress, page.conversationId))}>
            {t("catch.keep")}
          </Button>
        ) : null}
        {/* The same button to the end: the focus stays on it. */}
        <Button wide variant="main" className="flex-1" onClick={page ? next : closeCatchUp}>
          {page ? t("story.next") : t("catch.finish")}
        </Button>
      </div>
    </div>
  )

  return (
    <Surface
      open={open}
      onClose={closeCatchUp}
      label={t("catch.title")}
      full
      className={docked ? "" : "h-190 max-w-110"}
      head={head}
      foot={foot}
      onKeyDown={onKeyDown}
    >
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        data-catch-page={page?.conversationId ?? ""}
      >
        {/* The ground of the list it opens from. */}
        <Wallpaper />
        <div aria-hidden="true" className="pane-ground pointer-events-none absolute inset-0" />
        {failed ? (
          <Card>
            <Failed title={t("talk.failedTitle")} text={t("talk.failedText")} onRetry={retry} />
          </Card>
        ) : ended ? (
          <Done kept={kept} />
        ) : !page || loaded.state === "loading" ? (
          <Bubbles />
        ) : loaded.state === "failed" ? (
          <Card>
            <Failed title={t("talk.failedTitle")} text={t("talk.failedText")} onRetry={loaded.retry} />
          </Card>
        ) : loaded.state === "gone" ? (
          <Card>
            <Empty
              icon={page.groupId ? "lock" : "chat"}
              title={t(page.groupId ? "gs.roomClosed" : "talk.goneTitle")}
              text={t(page.groupId ? "gs.roomClosedText" : "talk.goneText")}
            />
          </Card>
        ) : shown.length === 0 ? (
          <Card>
            <Empty icon="chat" title={t("catch.nothing")} text={t("catch.nothingText")} />
          </Card>
        ) : (
          <Glance value={leave}>
            <Messages key={page.conversationId} page={page} shown={shown} older={news?.more === true} onOpen={leave} />
          </Glance>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {page
          ? [name, where, position].filter(Boolean).join(". ")
          : ended
            ? [t("catch.done"), kept > 0 ? t("catch.kept", { count: kept }) : ""].filter(Boolean).join(". ")
            : ""}
      </p>
    </Surface>
  )
}

// ---- its parts -----------------------------------------------------------------------------------------------------

const rowOf = (store: Store, page: CatchUpPage) =>
  store.home.find((r) => r.type === "conversation" && r.conversation.id === page.conversationId)

const nameOf = (store: Store, page: CatchUpPage) => {
  const row = rowOf(store, page)
  return roomOf(store, page)?.name ?? (row ? homeRowTitle(row) : t("conversation"))
}

/** "2 new messages", and for a Room its Group. */
const whereOf = (store: Store, page: CatchUpPage, news: ReturnType<typeof newCount>) => {
  const count = !news || news.count === 0 ? null : t("receipt.newMessages", { count: news.count })
  const group = page.groupId ? store.groups[page.groupId]?.group.name : undefined
  return [group ? iso(group) : null, page.mentioned && page.groupId ? t("catch.mentions") : count]
    .filter(Boolean)
    .join(" · ")
}

const PagePhoto = ({ store, page }: { store: Store; page: CatchUpPage }) => {
  const room = roomOf(store, page)
  const row = rowOf(store, page)
  return (
    <span aria-hidden="true" className="flex shrink-0">
      {room ? <RoomPhoto room={room} size={40} /> : row ? <ChatPhoto row={row} size={40} /> : null}
    </span>
  )
}

/** One for each conversation; those before this one and this one are full. */
const Bars = ({ count, at }: { count: number; at: number }) =>
  // Too many to tell apart are one line.
  count > 24 ? (
    <div
      aria-hidden="true"
      className="mx-1 h-0.75 overflow-hidden rounded-pill bg-[color-mix(in_srgb,var(--ink)_18%,transparent)]"
    >
      <span className="block h-full bg-accent" style={{ width: `${(100 * Math.min(at + 1, count)) / count}%` }} />
    </div>
  ) : (
    <div aria-hidden="true" className="flex gap-1 px-1">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-0.75 min-w-0 flex-1 rounded-pill",
            i <= at ? "bg-accent" : "bg-[color-mix(in_srgb,var(--ink)_18%,transparent)]",
          )}
        />
      ))}
    </div>
  )

const Card = ({ children }: { children: ReactNode }) => (
  <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
    <KeepLive />
    <div className="glass m-auto max-w-full rounded-sheet">{children}</div>
  </div>
)

const Done = ({ kept }: { kept: number }) => (
  <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
    <span className="mb-2 flex h-16 w-16 items-center justify-center rounded-pill bg-accent-soft text-accent-text">
      <Icon name="check" size={32} />
    </span>
    <h2 className="m-0 text-title font-bold text-balance">{t("catch.done")}</h2>
    {kept > 0 ? <p className="m-0 text-sub text-ink-2">{t("catch.kept", { count: kept })}</p> : null}
  </div>
)

const Bubbles = () => (
  <div role="status" aria-label={t("talk.loadingMessages")} className="relative flex flex-col gap-2 p-3">
    {["w-3/5", "w-2/5", "w-1/2"].map((w) => (
      <Skeleton key={w} className={cn("h-11 rounded-bubble bg-bubble", w)} />
    ))}
  </div>
)

const Messages = ({
  page,
  shown,
  older,
  onOpen,
}: {
  page: CatchUpPage
  shown: ReadonlyArray<Message>
  /** New ones before these aren't here. */
  older: boolean
  onOpen: (side: null) => void
}) => {
  const { store } = useSessionState()
  const [width, ref] = useWidth()
  const me = store.me?.person.id ?? null
  const { conversationId } = page
  const rows = useMemo(() => messageRows(shown, { conversationId, context: "main", me }), [shown, conversationId, me])
  // A Room opens on the first message that mentions me; what came before it is above.
  const named = page.mentioned
    ? shown.find(
        (m) =>
          !isFromBlocked(store, m) &&
          (m.mentions.some((x) => sameId(x.memberId, me)) || (m.replyTo && sameId(m.replyTo.authorId, me))),
      )
    : undefined
  const mark = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (named && named !== shown[0]) mark.current?.scrollIntoView?.({ block: "center" })
    // As it opens.
  }, [])
  return (
    <div
      ref={ref}
      role="log"
      aria-live="off"
      aria-label={t("body.messages")}
      // The keyboard scrolls it.
      {...(web ? { tabIndex: 0 } : {})}
      className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain py-2 outline-offset-[-2px]"
    >
      <KeepLive />
      <TalkWidth.Provider value={width}>
        {older ? (
          <div className="flex flex-col items-center gap-1 p-3 text-center">
            <p className="talk-pill m-0 rounded-pill px-3 py-1 text-meta">{t("catch.older")}</p>
            <Button className="glass" onClick={() => onOpen(null)}>
              {t("catch.openChat")}
            </Button>
          </div>
        ) : null}
        {rows.map((r) => (
          <div
            key={r.key}
            ref={
              r.id !== undefined && r.id === named?.id ? (el: HTMLDivElement | null) => void (mark.current = el) : null
            }
          >
            {r.node}
          </div>
        ))}
      </TalkWidth.Provider>
    </div>
  )
}

/** One id for one text to one place: sent again after a lost answer, the server has it once. */
const newId = () => `cu_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** The reply field. What is written is the conversation's own draft, so it is there too when I go on without sending. */
const Reply = ({
  conversationId,
  name,
  newest,
  onSent,
}: {
  conversationId: string
  name: string
  newest: Message | undefined
  onSent: (m: Message) => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const view = store.conversations[conversationId]
  const kind = view?.conversation.kind
  // A Bot with Threads, and what an automation posted, are answered in the Thread: the one that was last as the page
  // opened, so that what arrives doesn't move what is being written.
  const [last] = useState(newest)
  const inThread = last !== undefined && (isBotThreads(store, conversationId) || isAutomationPill(last))
  const rootId = inThread ? (last.threadRootId ?? last.id) : null
  const key = rootId ? threadKey(rootId) : conversationId
  const draft = useUi((u) => u.drafts[key] ?? "")
  const [busy, setBusy] = useState(false)
  const sending = useRef<{ readonly body: string; readonly id: string } | null>(null)
  const forum = Object.values(store.groups).some((g) =>
    g.rooms.some((r) => r.room.conversationId === conversationId && r.room.kind === "forum"),
  )
  if (
    !view ||
    kind === undefined ||
    forum ||
    !canIn(store, conversationId, rootId ? "SendInThreads" : "SendMessages") ||
    blockedPartner(store, kind, view.members.people)
  )
    return null

  const send = () => {
    const { body, stickers } = resolveDraft(store, key, draft)
    if (busy || body === "" || overLimit(body)) return
    // Before it leaves the device, as in the composer: a Bot I haven't allowed asks first, and Allow sends it.
    if (holds(session, conversationId, [body], send)) return
    if (sending.current?.body !== body) sending.current = { body, id: newId() }
    const link = draftLink(body, getUi().linkDismissed[key])
    setBusy(true)
    session
      .call("messages.send", {
        clientId: sending.current.id,
        conversationId: conversationId as never,
        body,
        threadRootId: rootId as never,
        alsoSentToRoom: false,
        replyToId: null,
        ...(link === undefined ? {} : { linkPreview: link }),
        ...(getUi().internalNote[key] ? { visibility: "internal" as const } : {}),
        ...(stickers.length > 0 ? { stickers: spansOf(stickers) } : {}),
      })
      .then(
        (message) => {
          session.update((s) =>
            applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: conversationId }),
          )
          setUi((u) => ({ drafts: { ...u.drafts, [key]: "" } }))
          onSent(message)
        },
        (e: Error & { readonly code?: string }) => {
          setBusy(false)
          if (e.code === "bot-consent")
            return void askRefused(session, conversationId, body, send).catch(() => toast(e.message))
          toast(e.message)
        },
      )
  }
  return (
    <div className="flex min-w-0 flex-col short:flex-1">
      <VisibilityStrip draftKey={key} store={store} />
      <form
        className="flex items-center rounded-pill bg-field"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input
          value={draft}
          maxLength={MAX_BODY}
          // Once it is sent the page goes on: nothing more can be written to it.
          readOnly={busy}
          dir={draft === "" ? undefined : "auto"}
          placeholder={t("body.reply")}
          aria-label={t("write.replyTo", { name })}
          className="h-hit min-w-0 flex-1 rounded-pill bg-transparent px-4 text-body text-ink outline-none placeholder:text-muted"
          onChange={(e) => setDraft(key, e.currentTarget.value)}
        />
        <IconButton
          label={t("story.send")}
          icon="send"
          type="submit"
          disabled={busy || draft.trim() === ""}
          className="rtl:-scale-x-100"
        />
      </form>
    </div>
  )
}

// The composer of every conversation: a glass pill with the text, what it replies to and a link's preview, a round button
// that sends or records, and over them the list of a word being typed, what is wrong, or the emoji panel.
import {
  applyFormat,
  canIn,
  channelOfConversation,
  charsLeft,
  directory,
  groupMentionHandles,
  highlightMarkdown,
  rolesOf,
  emojiSuggestions,
  type Format,
  insertAt,
  lastEditable,
  messageText,
  overLimit,
  pickName,
  pushRecent,
  resolveStickers,
  roomOfConversation,
  groupOfConversation,
  splitLong,
  stickerLibrary,
  type Store,
  stickerTokens,
  tClient,
  whoOf,
} from "@nawah/client"
import { openGroupSettings } from "../../app/nav.ts"
import { type GroupId, MAX_BODY, type RoomWithUnread, type Sticker } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { One, useKeyboardValues } from "one"
import { useDerive } from "one/values"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { useLayout, useMobile } from "../../app/layout.ts"
import { getUi, setDraft, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { haptic } from "../../motion/index.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Check, cn, Icon, IconButton, press, Sheet, useDismiss } from "../../ui/index.ts"
import { MuteSheet, useNotify } from "../group/MuteSheet.tsx"
import { GlassFill } from "../../ui/GlassFill"
import { VisibilityStrip } from "../agents/VisibilityStrip.tsx"
import { SuspendedGate, useSuspension } from "../reports/Suspended.tsx"
import { EmojiPanel } from "../stickers/EmojiPanelLater.tsx"
import { StickerButton } from "../stickers/Sticker.tsx"
import { PermissionSheet } from "./attach/PermissionSheet.tsx"
import { useAdding } from "./attach/useAdding.tsx"
import { release } from "./attach/release" // no extension: the platform file wins
import { dropVoice, KeptPill, RecordingPill, useVoice, VoiceButton } from "./attach/Voice.tsx"
import type { Mark, Sel } from "./composer/editing.ts"
import { launch } from "./composer/flight.ts"
import { Ground, type PillRaise, Raising, usePillRaise } from "./composer/raise.tsx"
import "./composer/keyboardRoom" // no extension: the platform file wins
import { LinkRow } from "./composer/LinkRow.tsx"
import { LiveEditor } from "./composer/LiveEditor"
import { keepFocus, Note, NothingCalled, OfferList, PillRow, Rise } from "./composer/Over.tsx"
import {
  draftTarget,
  editKey,
  focusComposer,
  mountedComposers,
  sendContent,
  sendSticker,
  sendTyping,
  setReplyTo,
  submitDraft,
  threadKey,
} from "./composer/send.ts"
import { busyElsewhere, focusLost, touchKeyboard } from "./composer/touch"
import { guestIn, type Offer, roomOf, useOffers } from "./composer/useOffers.tsx"
import { FormatBar, WriteSheet } from "./composer/WriteSheet.tsx"
import { cancelEdit, startEdit, useMessageActions } from "./message/actions.ts"
import { findMessage } from "./message/find.ts"

export interface ComposerProps {
  readonly conversationId: string
  /** A Thread's root id when composing a reply in a Thread; null for the conversation's main flow. */
  readonly threadRootId: string | null
  /** Overrides the placeholder (a threads-mode Bot chat's open Thread). */
  readonly placeholder?: string
  /** In the microphone's place while nothing is written (Stop, while a Bot works). */
  readonly idle?: ReactNode
}

const NO_PICKS = {}
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim()

/** Its name for a screen reader, what stands in it while it is empty, and the "Also send to …" of a Thread's. */
const labels = (store: Store, conversationId: string, threadRootId: string | null) => {
  const view = store.conversations[conversationId]
  const c = view?.conversation
  if (threadRootId) {
    const placeholder =
      findMessage(store, threadRootId)?.kind === "bot-reply" ? t("body.taskPlaceholder") : t("body.replyPlaceholder")
    // A forum's flow is its Posts, a Room I can't write in takes no copy, and a channel's comments stay on their Post.
    const alone =
      channelOfConversation(store, conversationId) !== null ||
      c?.kind === "bot-chat" ||
      (c?.kind === "room" &&
        (roomOfConversation(store, conversationId)?.kind === "forum" || !canIn(store, conversationId, "SendMessages")))
    return {
      label: placeholder,
      placeholder,
      alsoSend: alone ? null : t(c?.kind === "room" ? "also.room" : "also.chat"),
    }
  }
  const bot = c?.kind === "bot-chat" ? view!.members.bots[0] : undefined
  const room = c?.kind === "room" ? roomOfConversation(store, conversationId) : undefined
  const other = view?.members.people.find((p) => p.person.id !== store.me?.person.id)
  return {
    label: bot
      ? t("placeholder.bot", { name: bot.bot.displayName })
      : room
        ? t("placeholder.room", { room: room.name })
        : t("placeholder.person", { name: other?.person.displayName ?? "" }).trim(),
    placeholder: t("write.here"),
    alsoSend: null,
  }
}

/** At the top of the pill: what is being changed, what it replies to, that it starts a Thread, a link's preview. */
const Rows = ({ draftKey, store, by: raise }: { draftKey: string; store: Store; by: PillRaise }) => {
  const replyId = useUi((u) => u.replyingTo[draftKey])
  const starting = useUi((u) => u.startingThread === draftKey)
  const editing = useUi((u) => u.editing !== null && editKey(u.editing.messageId) === draftKey)
  if (editing)
    return (
      <Raising by={raise} more={null}>
        <PillRow icon="edit" title={t("talk.editing")} />
      </Raising>
    )
  const q = replyId ? findMessage(store, replyId) : undefined
  const by = q ? whoOf(directory(store), q.authorId) : null
  const rows =
    starting || replyId ? (
      <>
        {starting ? (
          <PillRow
            data-starting-thread=""
            icon="thread"
            title={t("threads.starting")}
            sub={t("threads.startingSub")}
            close={t("threads.cancelStart")}
            onClose={() => setUi({ startingThread: null })}
          />
        ) : null}
        {replyId ? (
          <PillRow
            icon="reply"
            title={
              by
                ? t("write.replyTo", { name: by.id === store.me?.person.id ? t("talk.you") : by.name })
                : t("replyingToMessage")
            }
            sub={q ? oneLine(q.deletedAt === null ? messageText(q) : "") || tClient("message.deleted") : null}
            close={t("composer.cancelReply")}
            onClose={() => setReplyTo(draftKey, null)}
          />
        ) : null}
      </>
    ) : null
  return (
    <Raising by={raise} more={<LinkRow draftKey={draftKey} />}>
      {rows}
    </Raising>
  )
}

/** The keyboard lies over a long message there: its text starts lower, and grows, or the formats over it would scroll away. */
const IOS = process.env.ONE_PLATFORM === "ios"

/** The clock, the chat's bar and the message box. */
const ABOVE = 210

/** With one pane the emoji panel stands under the composer, in the keyboard's place. Back closes it. */
const Dock = ({ onClose, children }: { onClose: () => void; children: ReactNode }) => {
  const { height } = useLayout()
  const tall = Math.max(200, Math.min(330, height * 0.44))
  // iOS lays the keyboard of its search over the window: between that and the chat's bar there is less room.
  const keyboard = useKeyboardValues().height
  const low = useDerive(() => Math.max(150, Math.min(tall, height - keyboard.get() - ABOVE)), [tall, height, keyboard])
  useDismiss(onClose)
  useEffect(() => void One.Keyboard.dismiss(), [])
  return (
    <Rise by={48}>
      <div
        role="dialog"
        aria-label={t("write.panel")}
        className="relative mt-2 flex flex-col overflow-hidden rounded-card bg-bg shadow-(--glass-shadow)"
        {...(IOS ? { motion: { height: low } } : { style: { height: tall } })}
      >
        {children}
      </div>
    </Rise>
  )
}

/** Only read here: at least I can say how much it tells me. */
const RoomMute = ({ conversationId }: { conversationId: string }) => {
  const at = groupOfConversation(useSessionState().store, conversationId)
  return at ? <MuteButton groupId={at.view.group.id} room={at.room} /> : null
}
const MuteButton = ({ groupId, room }: { groupId: GroupId; room: RoomWithUnread }) => {
  const notify = useNotify(groupId, room)
  const [asking, setAsking] = useState(false)
  if (!notify) return null
  return (
    <>
      <Button className="shrink-0" onClick={() => (notify.muted ? notify.mute(null) : setAsking(true))}>
        {t(notify.muted ? "gs.unmute" : "gs.mute")}
      </Button>
      <MuteSheet groupId={groupId} room={room} open={asking} onClose={() => setAsking(false)} />
    </>
  )
}

/** Who could let me write: the Group's Members, its owner and admins first. */
const WhoCan = ({ conversationId }: { conversationId: string }) => {
  const at = groupOfConversation(useSessionState().store, conversationId)
  return at ? (
    <Button className="shrink-0" onClick={() => openGroupSettings(at.view.group.id, "members")}>
      {t("write.whoCan")}
    </Button>
  ) : null
}

/** The @words of a draft that name nobody, so they aren't drawn as mentions (CM09). */
const unknownMentions = (
  store: Store,
  dir: ReturnType<typeof directory>,
  conversationId: string | null,
  text: string,
) => {
  if (!text.includes("@")) return []
  const found = highlightMarkdown(text).filter((s) => s.kind === "mention")
  if (found.length === 0) return []
  const groupId = conversationId ? store.conversations[conversationId]?.conversation.groupId : null
  const known = [
    ...[...dir.values()].map((w) => w.handle),
    ...(groupId ? groupMentionHandles(text, rolesOf(store, groupId)) : []),
    ...(groupId ? (store.groups[groupId]?.rooms.map((r) => r.room.name) ?? []) : []),
  ].map((h) => h.toLowerCase())
  // A role of two words is marked by its first one.
  const names = (word: string) => known.some((k) => k === word || k.startsWith(`${word} `))
  return found
    .filter((s) => !names(text.slice(s.from + 1, s.to).toLowerCase()))
    .map((s) => ({ from: s.from, to: s.to, kind: "unknown" as const }))
}

/** In place of the composer, where I may not write. */
const Locked = ({ store, conversationId, thread }: { store: Store; conversationId: string; thread: boolean }) => (
  <div className="shrink-0 p-2">
    <div
      role="status"
      data-glass=""
      className="glass relative m-0 flex min-h-13 items-center justify-center gap-2 rounded-card px-4 py-2 text-center text-sub text-ink-2"
    >
      <GlassFill radius={22} strong />
      <Icon name="lock" size={18} className="shrink-0" />
      <p className="m-0 min-w-0">
        {t(
          thread
            ? "perm.cantReply"
            : roomOfConversation(store, conversationId)?.kind === "announcements"
              ? "announce.locked"
              : "perm.cantSend",
        )}
      </p>
      {thread || roomOfConversation(store, conversationId)?.kind !== "announcements" ? null : (
        <RoomMute conversationId={conversationId} />
      )}
      {thread || roomOfConversation(store, conversationId)?.kind === "announcements" ? null : (
        <WhoCan conversationId={conversationId} />
      )}
    </div>
  </div>
)

export const Composer = (p: ComposerProps) => {
  const { store } = useSessionState()
  const suspended = useSuspension()
  if (suspended) return <SuspendedGate until={suspended.until!} />
  // Without the Room's right to write here, a line in place of the composer (SPEC permissions §A).
  const replies = p.threadRootId ? (findMessage(store, p.threadRootId)?.replyCount ?? 0) : 0
  const flag = p.threadRootId ? (replies > 0 ? "SendInThreads" : "CreateThreads") : "SendMessages"
  return canIn(store, p.conversationId, flag) ? (
    <Writing {...p} />
  ) : (
    <Locked store={store} conversationId={p.conversationId} thread={p.threadRootId !== null} />
  )
}

const Writing = (p: ComposerProps) => {
  const session = useSession()
  const { store } = useSessionState()
  const single = useMobile()
  const { height, size } = useLayout()
  const placeKey = p.threadRootId ? threadKey(p.threadRootId) : p.conversationId
  // A message being changed takes this composer; what was being written here waits under its own key.
  const editing = useUi((u) => (u.editing?.key === placeKey ? u.editing.messageId : null))
  const draftKey = editing === null ? placeKey : editKey(editing)
  const { saveEdit } = useMessageActions()
  const draft = useUi((u) => u.drafts[draftKey] ?? "")
  const full = useUi((u) => u.fullEditor === draftKey)
  const picks = useUi((u) => u.stickerPicks[draftKey]) ?? NO_PICKS
  const suggest = useUi((u) => u.suggestStickers)
  const alsoOn = useUi((u) => u.alsoSendToRoom)
  const focus = useUi((u) => (u.composerFocus?.key === draftKey ? u.composerFocus.n : 0))
  // The selection: reported by the editor, or set by a format or an emoji for the editor to put back. An edit drops it.
  // Kept in a ref too: the draft's store update can render before this state lands, and must carry the caret.
  const [, setSelState] = useState<Sel | null>(null)
  const selRef = useRef<Sel | null>(null)
  const pickSel = (v: Sel | null) => {
    selRef.current = v
    setSelState(v)
  }
  const sel = selRef.current
  const [index, setIndex] = useState(0)
  /** Where the word starts whose list Escape closed. */
  const [closed, setClosed] = useState<number | null>(null)
  const [panel, setPanel] = useState(false)
  // What opens from the panel (a pack, a new sticker) stands in its place.
  const sheet = useUi((u) => u.sheet !== null || u.consent !== null)
  useEffect(() => {
    if (sheet) setPanel(false)
  }, [sheet])
  const [tall, setTall] = useState(false)
  const [hint, setHint] = useState<"short" | "failed" | null>(null)
  const [micOff, setMicOff] = useState(false)
  const sent = useUi((u) => u.sentCounts[p.threadRootId ?? p.conversationId] ?? 0)
  const raise = usePillRaise({ sent, editing: editing !== null })
  const { pill } = raise
  const smile = useRef<HTMLButtonElement>(null)
  const dir = useMemo(() => directory(store), [store])
  const target = draftTarget(store, draftKey)
  const lib = stickerLibrary(store)

  const typed = useOffers(store, dir, target?.conversationId ?? null, draft)
  const offers = typed && typed.start !== closed ? typed : null
  const list = offers?.list ?? []
  const at = Math.min(index, Math.max(0, list.length - 1))
  const listId = `offers-${placeKey.replace(/[^a-z0-9]/gi, "")}`
  // What is sent, and so measured: the draft with its `:name:`s resolved.
  const body = useMemo(() => resolveStickers(draft, picks, lib).body, [draft, picks, lib])
  const empty = body === ""
  const long = overLimit(body)
  const left = charsLeft(body)
  const parts = useMemo(() => (long ? splitLong(draft).length : 1), [long, draft])
  // An emoji at the end: the stickers tagged with it. It reads my whole library, and this draws on every live event.
  const suggesting = suggest && typed === null && draft !== ""
  const fits = useMemo(() => (suggesting ? emojiSuggestions(draft, lib) : null), [suggesting, draft, lib])
  const guest = editing === null && target ? guestIn(store, target.conversationId, draft) : undefined
  const { label, placeholder, alsoSend } = labels(store, p.conversationId, p.threadRootId)

  useEffect(() => {
    mountedComposers.add(draftKey)
    return () => void mountedComposers.delete(draftKey)
  }, [draftKey])
  // Another draft (another chat) starts with nothing picked.
  useEffect(() => {
    pickSel(null)
    setPanel(false)
    setHint(null)
    setClosed(null)
  }, [draftKey])
  // Beside the list a chat opens ready to write in, as on any computer. Not where that would bring up a keyboard, nor
  // while something else is being typed in or stands over the page.
  useEffect(() => {
    if (single || touchKeyboard() || p.threadRootId !== null) return
    const timer = setTimeout(() => !busyElsewhere() && focusComposer(placeKey), 60)
    return () => clearTimeout(timer)
  }, [placeKey])
  useEffect(() => {
    if (typed === null && closed !== null) setClosed(null)
  }, [typed === null])
  useEffect(() => {
    if (hint === null) return
    const timer = setTimeout(() => setHint(null), 6000)
    return () => clearTimeout(timer)
  }, [hint])

  const change = (value: string, next: Sel | null = null) => {
    pickSel(next)
    setIndex(0)
    if (hint) setHint(null)
    setDraft(draftKey, value)
    if (target && value !== "" && editing === null) sendTyping(session, target)
  }
  const format = (f: Format) => {
    // The selection as it is now: a key pressed right after choosing words comes before the next drawing.
    const r = applyFormat(draft, selRef.current ?? { start: draft.length, end: draft.length }, f)
    change(r.text, r.sel)
  }
  const insert = (text: string, from: Sel | null) => {
    const r = insertAt(draft, from, text)
    change(r.text, r.sel)
  }
  const pickEmoji = (char: string) => {
    insert(char, sel)
    setUi((u) => ({ recentEmoji: pushRecent(u.recentEmoji, char) }))
  }
  /** Puts a sticker's `:name:` in the draft: at the caret, or over what was typed from `start` on. */
  const insertSticker = (sticker: Sticker, start: number | null = null, after = "") => {
    const name = pickName(sticker, picks)
    setUi((u) => ({ stickerPicks: { ...u.stickerPicks, [draftKey]: { ...picks, [name]: sticker } } }))
    insert(`:${name}:${after}`, start === null ? sel : { start, end: draft.length })
  }
  const pick = (o: Offer | undefined) => {
    if (!o) return
    if ("text" in o.pick) change(o.pick.text)
    else insertSticker(o.pick.sticker, o.pick.start, " ")
  }
  const sendBig = (sticker: Sticker) => sendSticker(session, placeKey, sticker)
  /** In place of a lone emoji it goes big, else it takes the emoji's place. */
  const useFit = (sticker: Sticker, start: number) => {
    if (editing !== null || draft.slice(0, start).trim() !== "") return insertSticker(sticker, start, " ")
    change("")
    sendBig(sticker)
  }
  const submit = (split = false) => {
    if (editing !== null) return long ? undefined : saveEdit()
    launch(placeKey, pill.current)
    if (!submitDraft(session, draftKey, split)) return
    haptic("select")
    pickSel(null)
  }
  const escape = () => {
    if (offers && (list.length > 0 || offers.nothing)) setClosed(offers.start)
    else if (panel) setPanel(false)
    else if (editing !== null) cancelEdit()
    else if (getUi().startingThread === draftKey) setUi({ startingThread: null })
    else if (getUi().replyingTo[draftKey]) setReplyTo(draftKey, null)
    else return false
    return true
  }
  const closeFull = () => {
    setUi({ fullEditor: null })
    focusComposer(draftKey)
  }
  const closePanel = () => {
    setPanel(false)
    focusComposer(draftKey)
  }
  /** Escape or Back from the panel: on the web the focus goes back to the button that opened it. */
  const leavePanel = () => {
    if (process.env.ONE_PLATFORM !== "web") return closePanel()
    setPanel(false)
    smile.current?.focus()
  }

  const voice = useVoice({
    place: placeKey,
    send: (place, v) => sendContent(session, place, { files: [v] }, ""),
    short: () => setHint("short"),
    off: (denied) => (denied ? setMicOff(true) : setHint("failed")),
  })
  const adding = useAdding({
    draftKey: placeKey,
    pane: pill,
    drop: editing === null,
  })
  // A recording I walked away from, or that another one ended.
  const kept = useUi((u) => u.voiceDrafts[placeKey])
  const waits = editing === null && !voice.rec ? kept : undefined
  const end = useRef<HTMLButtonElement>(null)
  const going = voice.rec !== null && voice.rec.mode !== "hold"
  // The microphone's button is gone, and the keyboard with it: Send is what comes next.
  useEffect(() => {
    if (going && !touchKeyboard() && focusLost()) end.current?.focus()
  }, [going])

  const marks = (text: string): ReadonlyArray<Mark> => [
    ...stickerTokens(text, picks, lib).map((x) => ({ from: x.start, to: x.end, kind: "sticker" as const })),
    ...(overLimit(text) ? [{ from: MAX_BODY, to: text.length, kind: "over" as const }] : []),
    ...unknownMentions(store, dir, target?.conversationId ?? null, text),
  ]
  const editor = (inFull: boolean) => (
    <LiveEditor
      key={inFull ? "full" : "line"}
      draftKey={draftKey}
      text={draft}
      sel={sel}
      picking={!inFull && list.length > 0}
      multiline={inFull}
      enterSends={!inFull && !touchKeyboard()}
      label={p.placeholder ?? label}
      placeholder={p.placeholder ?? placeholder}
      listId={!inFull && list.length > 0 ? listId : null}
      activeId={!inFull && list.length > 0 ? `${listId}-${at}` : null}
      focus={focus}
      quiet={inFull ? false : panel || full}
      className={cn(
        "md-editor min-w-0 flex-1 overflow-y-auto px-1.5 py-2.5 text-body leading-(--write-line) wrap-anywhere whitespace-pre-wrap outline-none focus-visible:outline-none",
        inFull
          ? cn("flex-auto", IOS && height < 900 ? (size === "short" ? "min-h-14" : "min-h-28") : "min-h-60")
          : cn("min-h-hit", size === "short" ? "max-h-17" : "max-h-35"),
        !inFull && tall && "md-editor-more",
      )}
      marks={marks}
      onInput={(text) => change(text)}
      onSelect={pickSel}
      onFocus={() => single && setPanel(false)}
      {...(inFull ? {} : { onTall: setTall })}
      onFormat={format}
      onKey={(key) => {
        if (list.length === 0) {
          const last =
            key === "ArrowUp" && target
              ? lastEditable(store, target.conversationId, target.threadRootId, getUi().goneIds)
              : null
          if (last && draft === "" && editing === null) startEdit(last, placeKey)
          return
        }
        if (key === "ArrowDown") return setIndex((at + 1) % list.length)
        if (key === "ArrowUp") return setIndex((at - 1 + list.length) % list.length)
        pick(list[at])
      }}
      onSubmit={() => submit()}
      onEscape={inFull ? () => (closeFull(), true) : escape}
    />
  )

  const emojiPanel = (
    <EmojiPanel
      onEmoji={pickEmoji}
      // One tap sends it, whatever is written: the text stays. In a message being changed it can only go in the text.
      onSticker={(x) => (editing === null ? sendBig(x) : insertSticker(x))}
      {...(editing === null ? { onInText: (x: Sticker) => insertSticker(x) } : {})}
    />
  )
  const smileButton = (
    <IconButton
      ref={smile}
      label={t(panel && single ? "write.keyboard" : "write.panel")}
      icon={panel && single ? "keyboard" : "smile"}
      aria-expanded={panel}
      aria-haspopup="dialog"
      onMouseDown={keepFocus}
      onClick={() => (panel ? closePanel() : setPanel(true))}
    />
  )
  const tooLong = long ? (
    <Note
      icon="info"
      tone="bad"
      title={t("write.tooLong", { count: -left! })}
      text={editing === null ? t("write.tooLongText", { parts: formatNumber(parts) }) : t("write.cutNote")}
    >
      {editing === null ? (
        <Button className="px-4" onMouseDown={keepFocus} onClick={() => (submit(true), setUi({ fullEditor: null }))}>
          {parts === 2 ? t("write.sendTwo") : t("write.sendParts", { parts: formatNumber(parts) })}
        </Button>
      ) : null}
    </Note>
  ) : null
  const count =
    left !== null && !long ? (
      <span role="status" aria-label={t("write.left", { count: formatNumber(left) })} className="text-tiny text-muted">
        {formatNumber(left)}
      </span>
    ) : null

  const over =
    tooLong ??
    (sel && sel.start < sel.end && !panel ? (
      <Rise className="mb-2">
        <FormatBar onFormat={format} className="shadow-(--glass-shadow)" />
      </Rise>
    ) : offers && list.length > 0 ? (
      <OfferList id={listId} offers={offers} index={at} onPick={(i) => pick(list[i])} />
    ) : offers?.nothing ? (
      <NothingCalled what={offers.nothing} />
    ) : fits && fits.stickers.length > 0 && !panel ? (
      <Rise className="mb-2 w-fit max-w-full">
        <div
          role="group"
          aria-label={t("write.fits", { emoji: draft.slice(fits.start).trim() })}
          data-sticker-suggestions=""
          className="flex flex-col rounded-card bg-bg p-1.5 shadow-(--glass-shadow)"
        >
          <span aria-hidden="true" className="px-2.5 pt-1 text-meta font-semibold text-muted">
            {t("write.fits", { emoji: draft.slice(fits.start).trim() })}
          </span>
          <div className="flex overflow-x-auto [scrollbar-width:none]">
            {fits.stickers.map((x) => (
              <StickerButton
                key={x.id}
                sticker={x}
                size={52}
                keepFocus
                label={t("write.useSticker", { name: x.name })}
                className="h-16 w-16 shrink-0"
                onClick={() => useFit(x, fits.start)}
              />
            ))}
          </div>
        </div>
      </Rise>
    ) : guest ? (
      <Note
        icon="bot"
        title={t(roomOf(store, p.conversationId) ? "write.isGuest" : "write.isGuestChat", { name: guest.name })}
        text={t("write.guestText")}
      />
    ) : hint ? (
      <Note icon="mic" title={t(hint === "short" ? "rec.short" : "rec.failed")} text={t("rec.shortText")} />
    ) : null)

  const rec = voice.rec
  const go =
    editing !== null ? null : empty && !rec && !waits ? (
      (p.idle ?? <VoiceButton voice={voice} />)
    ) : rec?.mode === "hold" ? (
      <VoiceButton voice={voice} />
    ) : (
      <button
        ref={end}
        type="button"
        aria-label={t("composer.send")}
        {...(process.env.ONE_PLATFORM === "web" ? { title: t("composer.send") } : {})}
        disabled={long && !rec && !waits}
        onMouseDown={keepFocus}
        onClick={() => {
          if (rec) return voice.send()
          if (!waits) return submit()
          if (sendContent(session, placeKey, { files: [waits] }, "")) dropVoice(placeKey)
        }}
        className={cn(
          "flex h-13 w-13 shrink-0 items-center justify-center rounded-pill bg-accent text-accent-ink disabled:bg-field disabled:text-muted",
          press,
        )}
      >
        <Icon name="send" size={22} />
      </button>
    )

  return (
    <div
      data-composer={placeKey}
      className="relative shrink-0 p-2"
      style={{ paddingBottom: "calc(var(--space-2) + var(--keyboard, 0px))" }}
    >
      {over}
      {editing === null ? <VisibilityStrip draftKey={draftKey} store={store} /> : null}
      {alsoSend && editing === null ? (
        <div data-glass="" className="glass relative mb-2 w-fit rounded-pill ps-3 pe-4 font-medium">
          <GlassFill radius={22} strong />
          <Check label={alsoSend} checked={alsoOn} onToggle={(on) => setUi({ alsoSendToRoom: on })} />
        </div>
      ) : null}
      <div className="flex items-end gap-2">
        <div
          ref={pill}
          data-glass=""
          className={cn(
            "write-pill relative flex min-h-13 min-w-0 flex-1 flex-col rounded-sheet",
            process.env.ONE_PLATFORM !== "web" && "glass overflow-hidden",
          )}
        >
          <Ground lift={raise.lift} />
          <GlassFill radius={26} strong />
          {rec ? (
            <RecordingPill voice={voice} rec={rec} />
          ) : waits ? (
            <KeptPill
              v={waits}
              onDiscard={() => {
                dropVoice(placeKey)
                release(waits.uri)
              }}
            />
          ) : (
            <>
              <Rows draftKey={draftKey} store={store} by={raise} />
              {/* The text and its buttons, on one line until the text needs more. */}
              <div className="relative flex min-w-0 items-end p-1">
                {editing !== null ? <span className="w-2.5 shrink-0" /> : adding.button}
                {editor(false)}
                {tall ? (
                  <span
                    className={cn(
                      "flex shrink-0 items-center justify-between self-stretch",
                      size !== "short" && "flex-col",
                    )}
                  >
                    <IconButton
                      label={t("write.bigger")}
                      icon="expand"
                      size={20}
                      onMouseDown={keepFocus}
                      onClick={() => setUi({ fullEditor: draftKey })}
                    />
                    {count}
                    {smileButton}
                  </span>
                ) : (
                  smileButton
                )}
              </div>
            </>
          )}
          {editing !== null ? (
            <div className="relative flex justify-end gap-2 px-1.5 pb-1.5">
              <Button onClick={cancelEdit}>{t("common.cancel")}</Button>
              <Button variant="main" disabled={empty || long} onClick={() => submit()}>
                {t("common.save")}
              </Button>
            </div>
          ) : null}
        </div>
        {go}
      </div>
      {panel && single ? <Dock onClose={leavePanel}>{emojiPanel}</Dock> : null}
      <Sheet
        label={t("write.panel")}
        open={panel && !single}
        onCancel={leavePanel}
        anchor={smile}
        side="top"
        align="end"
      >
        <div className="flex flex-col" style={{ height: "min(430px, 66vh)" }}>
          {emojiPanel}
        </div>
      </Sheet>
      <WriteSheet
        open={full}
        onClose={closeFull}
        onFormat={format}
        onSubmit={() => (submit(), editing === null && setUi({ fullEditor: null }))}
        save={editing !== null}
        disabled={empty || long}
        note={full ? (tooLong ?? (count ? <div className="text-center">{count}</div> : null)) : null}
      >
        {full ? editor(true) : null}
      </WriteSheet>
      {adding.node}
      <PermissionSheet what="mic" open={micOff} onClose={() => setMicOff(false)} />
    </div>
  )
}

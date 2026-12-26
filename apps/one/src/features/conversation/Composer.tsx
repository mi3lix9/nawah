// Port of the composer in apps/web/src/features/conversation/view.ts (+ its App handlers): the glass pill with the
// live Markdown editor, the mention picker, the emoji panel, the format menu, the expanded editor, reply and
// New-thread strips, "Also send to room", typing and sending. The editor itself is ./composer/LiveEditor
// (contenteditable on the web, a textarea on native).
import { VisibilityStrip } from "../agents/VisibilityStrip.tsx"
import {
  applyFormat,
  channelOfConversation,
  emojiSuggestions,
  contactIds,
  applyMention,
  applySkill,
  botWho,
  canIn,
  groupMentionCandidates,
  roleHex,
  directory,
  type Format,
  insertAt,
  mentionCandidates,
  mentionQuery,
  messageText,
  roomLinkCandidates,
  type SkillCandidate,
  skillCandidates,
  skillQuery,
  overLimit,
  pushRecent,
  type Store,
  tClient,
  tooLongWords,
  type Who,
  whoOf,
  lastEditable,
  pickName,
  resolveStickers,
  stickerCandidates,
  stickerLibrary,
  stickerQuery,
  stickerTokens,
  roomOfConversation,
} from "@nawah/client"
import { type BotSkill, type BotWithStatus, findMentionTokens, type LinkPreview, type Sticker } from "@nawah/contracts"
import { One } from "one"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { getUi, setDraft, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotBadge, cn, Icon, IconButton, type IconName, Tooltip, useDismiss, useToast } from "../../ui/index.ts"
import { GlassFill } from "../../ui/GlassFill"
import { WhoAvatar } from "../shell/avatars.tsx"
import { EmojiPanel } from "../stickers/EmojiPanel.tsx"
import { StickerButton, StickerPicture } from "../stickers/Sticker.tsx"
import { cancelEdit, startEdit, useMessageActions } from "./message/actions.ts"
import type { Sel } from "./composer/editing.ts"
import { LiveEditor } from "./composer/LiveEditor"
import { Attach } from "./attach/Attach.tsx"
import { RoleDot, roleInk } from "../group/roles/parts.tsx"
import { useRoles } from "../group/roles/useRoles.ts"
import { type Recording, RecordingStrip, VoiceButton } from "./attach/Voice.tsx"
import { findMessage } from "./message/find.ts"
import { useMediaUrl } from "./message/useMediaUrl.ts"
import {
  dismissLink,
  draftLink,
  editKey,
  draftTarget,
  mountedComposers,
  sendContent,
  sendSticker,
  sendTyping,
  setReplyTo,
  submitDraft,
  threadKey,
} from "./composer/send.ts"

export interface ComposerProps {
  readonly conversationId: string
  /** A thread's root id when composing a reply in a thread; null for the conversation's main flow. */
  readonly threadRootId: string | null
  /** Overrides the placeholder (a threads-mode Bot chat's open thread). */
  readonly placeholder?: string
}

type FormatTool = {
  readonly format: Format
  readonly label: Parameters<typeof t>[0]
  readonly icon: IconName
  readonly keys?: string
}
const INLINE_TOOLS: ReadonlyArray<FormatTool> = [
  { format: "bold", label: "format.bold", icon: "bold", keys: "⌘B" },
  { format: "italic", label: "format.italic", icon: "italic", keys: "⌘I" },
  { format: "strike", label: "strike", icon: "strike", keys: "⌘⇧X" },
  { format: "code", label: "format.code", icon: "code", keys: "⌘E" },
  { format: "link", label: "format.link", icon: "link", keys: "⌘K" },
]
const BLOCK_TOOLS: ReadonlyArray<FormatTool> = [
  { format: "bullet", label: "bullets", icon: "bullets" },
  { format: "numbered", label: "numbers", icon: "numbers" },
  { format: "quote", label: "format.quote", icon: "quote" },
  { format: "codeblock", label: "format.codeblock", icon: "codeBlock" },
]

// Keep the editor's selection: these buttons mustn't take focus.
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()
type SelAt = Sel & { readonly x: number; readonly y: number }
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim()

/** The room a conversation is, with its Group's id; undefined for a Chat. */
const roomOf = (store: Store, conversationId: string) => {
  for (const view of Object.values(store.groups)) {
    const room = view.rooms.find((r) => r.room.conversationId === conversationId)
    if (room) return { groupId: view.group.id as string, room: room.room }
  }
  return undefined
}

const NO_PICKS = {}
const web = process.env.ONE_PLATFORM === "web"

/** Members of the conversation, as mention rows. */
const mentionMembers = (store: Store, dir: ReadonlyMap<string, Who>, conversationId: string) => {
  const members = store.conversations[conversationId]?.members
  return members
    ? [...members.people.map((p) => whoOf(dir, p.person.id)), ...members.bots.map((b) => whoOf(dir, b.bot.id))]
    : []
}

/** The placeholder and the "Also send to …" label, as the web's conversation, thread and Bot views give them. */
const labels = (store: Store, conversationId: string, threadRootId: string | null) => {
  const view = store.conversations[conversationId]
  const c = view?.conversation
  if (threadRootId) {
    const root = findMessage(store, threadRootId)
    return {
      placeholder: root?.kind === "bot-reply" ? t("body.taskPlaceholder") : t("body.replyPlaceholder"),
      // A forum's flow is its Posts, and a room I can't post in (Announcements) takes no copy either. A channel's
      // comments stay on their post.
      alsoSend:
        channelOfConversation(store, conversationId) !== null
          ? null
          : c?.kind === "room"
            ? roomOfConversation(store, conversationId)?.kind === "forum" ||
              !canIn(store, conversationId, "SendMessages")
              ? null
              : t("also.room")
            : c?.kind === "bot-chat"
              ? null
              : t("also.chat"),
    }
  }
  const bot = c?.kind === "bot-chat" ? view!.members.bots[0] : undefined
  const room =
    c?.kind === "room" && c.groupId
      ? store.groups[c.groupId]?.rooms.find((r) => r.room.conversationId === c.id)?.room
      : undefined
  const other = view?.members.people.find((p) => p.person.id !== store.me?.person.id)
  return {
    placeholder: bot
      ? t("placeholder.bot", { name: bot.bot.displayName })
      : room
        ? t("placeholder.room", { room: room.name })
        : // The first name: the whole one wraps the one-line pill on a phone ("Message Hussein").
          t("placeholder.person", { name: other?.person.displayName.split(" ")[0] ?? "" }).trim(),
    alsoSend: null,
  }
}

const Strip = (p: {
  label: string
  icon: IconName
  title: string
  sub: string | null
  close: string
  onClose: () => void
  starting?: boolean
}) => (
  <div
    role="status"
    aria-label={p.label}
    data-starting-thread={p.starting ? "" : undefined}
    data-glass=""
    // A card of the composer's own glass, rising into place over it (Telegram's reply panel).
    className="glass enter-rise relative mb-2 flex items-center gap-3 rounded-[20px] py-2 ps-2 pe-1.5"
  >
    <GlassFill radius={20} strong />
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
      <Icon name={p.icon} size={17} />
    </span>
    <div className="flex min-w-0 flex-1 flex-col text-[13px] leading-snug max-md:text-[14.5px] max-md:leading-5">
      <span className="truncate font-semibold text-[var(--accent)]">{p.title}</span>
      {p.sub !== null ? (
        <span dir="auto" className="truncate text-[var(--ink-2)]">
          {p.sub}
        </span>
      ) : null}
    </div>
    <IconButton
      label={p.close}
      icon="close"
      size={16}
      className="h-8 w-8 shrink-0 rounded-full bg-[var(--surface-2)]"
      onClick={p.onClose}
    />
  </div>
)

/** Above the composer: what it replies to (✕ cancels), or that its next message starts a thread. */
const Strips = ({ draftKey, store, dir }: { draftKey: string; store: Store; dir: ReadonlyMap<string, Who> }) => {
  const replyId = useUi((u) => u.replyingTo[draftKey])
  const starting = useUi((u) => u.startingThread === draftKey)
  const editing = useUi((u) => (u.editing && editKey(u.editing.messageId) === draftKey ? u.editing.messageId : null))
  const q = replyId ? findMessage(store, replyId) : undefined
  const was = editing ? findMessage(store, editing) : undefined
  if (editing !== null)
    return (
      <Strip
        label={t("talk.editing")}
        icon="edit"
        title={t("talk.editing")}
        sub={was ? oneLine(messageText(was)) : null}
        close={t("talk.cancelEdit")}
        onClose={cancelEdit}
      />
    )
  return (
    <>
      {starting ? (
        <Strip
          starting
          label={t("threads.starting")}
          icon="thread"
          title={t("threads.starting")}
          sub={t("threads.startingSub")}
          close={t("threads.cancelStart")}
          onClose={() => setUi({ startingThread: null })}
        />
      ) : null}
      <VisibilityStrip draftKey={draftKey} store={store} />
      <LinkStrip draftKey={draftKey} />
      {replyId ? (
        <Strip
          label={t("body.reply")}
          icon="reply"
          title={q ? t("composer.replyingTo", { name: whoOf(dir, q.authorId).name }) : t("replyingToMessage")}
          sub={q ? oneLine(q.deletedAt === null ? messageText(q) : "") || tClient("message.deleted") : null}
          close={t("composer.cancelReply")}
          onClose={() => setReplyTo(draftKey, null)}
        />
      ) : null}
    </>
  )
}

/** Previews the composer fetched, by link: retyping or another draft with the same link shows it at once. */
const previewCache = new Map<string, LinkPreview | null>()

/** `links.preview` for the draft's link, 500 ms after it stops changing; null on nothing to show or a failure. */
const useLinkPreview = (url: string | null): { readonly url: string; readonly preview?: LinkPreview } | null => {
  const session = useSession()
  const [, setLoaded] = useState(0)
  useEffect(() => {
    if (url === null || previewCache.has(url)) return
    let live = true
    const timer = setTimeout(() => {
      session
        .call("links.preview", { url })
        .then(
          (p) => previewCache.set(url, p),
          () => previewCache.set(url, null),
        )
        .finally(() => live && setLoaded((n) => n + 1))
    }, 500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, url])
  if (url === null) return null
  if (!previewCache.has(url)) return { url }
  const preview = previewCache.get(url)
  return preview ? { url, preview } : null
}

/** Above the composer: the preview of the draft's first link (Telegram, WhatsApp); × sends the link without it. */
const LinkStrip = ({ draftKey }: { draftKey: string }) => {
  const draft = useUi((u) => u.drafts[draftKey] ?? "")
  const dismissed = useUi((u) => u.linkDismissed[draftKey])
  const choice = draftLink(draft, dismissed)
  const found = useLinkPreview(choice ? choice.url : null)
  const thumb = useMediaUrl(found?.preview?.image?.id ?? null)
  if (!found) return null
  const p = found.preview
  return (
    <div
      role="status"
      aria-label={t("link.preview")}
      data-link-strip=""
      data-glass=""
      className="glass enter-rise relative mb-2 flex items-center gap-3 rounded-[20px] py-2 ps-2 pe-1.5"
    >
      <GlassFill radius={20} strong />
      {p?.image ? (
        <span className="h-9 w-9 shrink-0 overflow-hidden rounded-[10px] bg-[var(--hover)]">
          {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" /> : null}
        </span>
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
          <Icon name="link" size={17} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col text-[13px] leading-snug max-md:text-[14.5px] max-md:leading-5">
        {p ? (
          <>
            <span dir="auto" className="truncate font-semibold text-[var(--accent)]">
              {p.title ?? p.siteName}
            </span>
            <span dir="auto" className="truncate text-[var(--ink-2)]">
              {p.title ? (p.description ?? p.siteName) : (p.description ?? found.url)}
            </span>
          </>
        ) : (
          <span className="truncate text-[var(--muted)]">{t("link.loading")}</span>
        )}
      </div>
      <IconButton
        label={t("link.removePreview")}
        icon="close"
        size={16}
        className="h-8 w-8 shrink-0 rounded-full bg-[var(--surface-2)]"
        onClick={() => dismissLink(draftKey, found.url)}
      />
    </div>
  )
}

/** "Also send to room": a shadcn checkbox row along the composer pill's bottom. */
const AlsoSend = ({ label }: { label: string }) => {
  const checked = useUi((u) => u.alsoSendToRoom)
  return (
    <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-[var(--ink-2)] select-none">
      <span className="relative flex h-4 w-4 shrink-0">
        <input
          type="checkbox"
          className="peer h-4 w-4 cursor-pointer appearance-none rounded-[4px] border border-[var(--rule-strong)] bg-[var(--bg)] shadow-xs transition-colors checked:border-[var(--accent)] checked:bg-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          checked={checked}
          onChange={() => setUi((u) => ({ alsoSendToRoom: !u.alsoSendToRoom }))}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden items-center justify-center text-[var(--accent-ink)] peer-checked:flex"
        >
          <Icon name="check" size={12} />
        </span>
      </span>
      {label}
    </label>
  )
}

/** The guest Bots the server offers for this @query here (`bots.guests`), debounced; failures leave members only. */
const useGuests = (conversationId: string | null, query: string | null) => {
  const session = useSession()
  const [found, setFound] = useState<{ key: string; bots: ReadonlyArray<BotWithStatus> } | null>(null)
  const key = `${conversationId}\n${query}`
  useEffect(() => {
    if (conversationId === null || query === null) return
    let live = true
    const timer = setTimeout(() => {
      session
        .call("bots.guests", { conversationId: conversationId as never, query, limit: 5 })
        .then((bots) => live && setFound({ key, bots }))
        .catch(() => {})
    }, 150)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, conversationId, query, key])
  return found?.key === key ? found.bots.map(botWho) : []
}

/**
 * The Bots whose skills `$` lists: the Bot of a Bot Chat; elsewhere the Bots the draft @mentions, else the Bots in
 * the conversation. At most 3.
 */
const skillBots = (store: Store, dir: ReadonlyMap<string, Who>, conversationId: string, draft: string) => {
  const bots = store.conversations[conversationId]?.members.bots.map((b) => whoOf(dir, b.bot.id)) ?? []
  const byHandle = new Map([...dir.values()].filter((w) => w.bot).map((w) => [w.handle, w]))
  const named = findMentionTokens(draft).flatMap((tok) => byHandle.get(tok.handle) ?? [])
  return [...new Map((named.length > 0 ? named : bots).map((w) => [w.id, w])).values()].slice(0, 3)
}

/** Skills by Bot, kept 2 minutes: a person types `$` often, and asking means a round trip to the Bot's computer. */
const skillCache = new Map<string, { readonly at: number; readonly skills: ReadonlyArray<BotSkill> }>()
const SKILLS_TTL = 2 * 60_000

/** The skills of `bots` while a `$` query is open (null: closed), from the cache or `bots.skills`. */
const useSkills = (bots: ReadonlyArray<Who>, open: boolean): ReadonlyArray<SkillCandidate> => {
  const session = useSession()
  const [, setLoaded] = useState(0)
  const ids = bots.map((b) => b.id).join(",")
  useEffect(() => {
    if (!open) return
    let live = true
    for (const id of ids ? ids.split(",") : []) {
      const hit = skillCache.get(id)
      if (hit && Date.now() - hit.at < SKILLS_TTL) continue
      session
        .call("bots.skills", { botId: id as never })
        .then((skills) => {
          skillCache.set(id, { at: Date.now(), skills })
          if (live) setLoaded((n) => n + 1)
        })
        .catch(() => {})
    }
    return () => {
      live = false
    }
  }, [session, ids, open])
  if (!open) return []
  return bots.flatMap((b) =>
    (skillCache.get(b.id)?.skills ?? []).map((sk) => ({ botId: b.id, botName: b.name, ...sk })),
  )
}

/**
 * The phone app's panel: under the composer, in the keyboard's place, as wide as the screen. Not over the messages as
 * on the web, whose panel is placed and sized by percentages Android doesn't resolve. Back closes it.
 */
const DockedPanel = ({ onClose, children }: { onClose: () => void; children: ReactNode }) => {
  useDismiss(onClose)
  useEffect(() => void One.Keyboard.dismiss(), [])
  return (
    <div
      role="dialog"
      aria-label={t("emoji")}
      className="mt-2 flex flex-col overflow-hidden rounded-2xl border border-[var(--rule)] bg-[var(--bg)]"
      style={{ height: 340 }}
    >
      {children}
    </div>
  )
}

export const Composer = (p: ComposerProps) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const placeKey = p.threadRootId ? threadKey(p.threadRootId) : p.conversationId
  // A message being changed takes this composer; what was being written here waits under its own key.
  const editing = useUi((u) => (u.editing?.key === placeKey ? u.editing.messageId : null))
  const draftKey = editing === null ? placeKey : editKey(editing)
  const { saveEdit } = useMessageActions()
  const draft = useUi((u) => u.drafts[draftKey] ?? "")
  const full = useUi((u) => u.fullEditor === draftKey)
  const recent = useUi((u) => u.recentEmoji)
  const picks = useUi((u) => u.stickerPicks[draftKey]) ?? NO_PICKS
  const suggest = useUi((u) => u.suggestStickers)
  const focus = useUi((u) => (u.composerFocus?.key === draftKey ? u.composerFocus.n : 0))
  // The selection: reported by the editor, or set by a format / emoji for the editor to put back. An edit drops it.
  // Kept in a ref too: the draft's store update can render before this state lands, and must carry the caret.
  const [, setSelState] = useState<SelAt | null>(null)
  const selRef = useRef<SelAt | null>(null)
  const pickSel = (v: SelAt | null) => {
    selRef.current = v
    setSelState(v)
  }
  const sel = selRef.current
  const [mentionIndex, setMentionIndex] = useState(0)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [recording, setRecording] = useState<Recording>(null)
  const dir = useMemo(() => directory(store), [store])
  const target = draftTarget(store, draftKey)
  const q = mentionQuery(draft)
  const guests = useGuests(q && target ? target.conversationId : null, q?.query ?? null)
  const candidates =
    q && target
      ? mentionCandidates(
          mentionMembers(store, dir, target.conversationId),
          q.query,
          store.me?.person.id ?? null,
          guests,
          contactIds(store),
        )
      : []
  // @everyone, @room and roles, in a room where I may use them (above people and Bots).
  const roomRow = target ? roomOf(store, target.conversationId) : undefined
  const groupCands =
    q && roomRow ? groupMentionCandidates(store, roomRow.groupId, roomRow.room.id, q.query).slice(0, 6) : []
  useRoles(roomRow?.groupId)
  // Other Rooms of the Group, linked as `@<room name>` (after roles, before people).
  const roomCands =
    q && roomRow
      ? roomLinkCandidates(store.groups[roomRow.groupId]?.rooms.map((r) => r.room) ?? [], q.query, roomRow.room.id)
      : []
  // `$skill`: the skills of the Bots here (never at the same time as a mention: both read the draft's end).
  const sq = q ? null : skillQuery(draft)
  const skills = skillCandidates(
    useSkills(target && sq ? skillBots(store, dir, target.conversationId, draft) : [], sq !== null),
    sq?.query ?? "",
  )
  // `:na`: my stickers by name. An emoji at the end: the stickers tagged with it, in a strip over the composer.
  const lib = stickerLibrary(store)
  const stq = q || sq ? null : stickerQuery(draft)
  const stickers = stq ? stickerCandidates(lib, stq.query) : []
  const suggesting = suggest && !stq && draft !== ""
  // It reads my whole library, and the composer renders on every live event.
  const byEmoji = useMemo(() => (suggesting ? emojiSuggestions(draft, lib) : null), [suggesting, draft, lib])
  // What is sent, and so measured: the draft with its `:name:`s resolved.
  const body = useMemo(() => resolveStickers(draft, picks, lib).body, [draft, picks, lib])
  const total = groupCands.length + roomCands.length + candidates.length + skills.length + stickers.length
  const pickAt = (i: number) => {
    if (i < groupCands.length) return pickMention(groupCands[i]!.name)
    i -= groupCands.length
    if (i < roomCands.length) return pickMention(roomCands[i]!.name)
    i -= roomCands.length
    if (i < candidates.length) return pickMention(candidates[i]!.handle)
    i -= candidates.length
    if (sq && skills[i]) return change(applySkill(draft, sq.start, skills[i]!.name))
    i -= skills.length
    if (stq && stickers[i]) insertSticker(stickers[i]!, stq.start, " ")
  }
  const index = Math.min(mentionIndex, Math.max(0, total - 1))
  const listId = `mentions-${draftKey.replace(/[^a-z0-9]/gi, "")}`
  const { placeholder, alsoSend: also } = labels(store, p.conversationId, p.threadRootId)
  const alsoSend = editing === null ? also : null

  useEffect(() => {
    mountedComposers.add(draftKey)
    return () => void mountedComposers.delete(draftKey)
  }, [draftKey])
  // Another draft (a room switch) starts with nothing picked.
  useEffect(() => {
    pickSel(null)
    setEmojiOpen(false)
  }, [draftKey])

  const change = (value: string, next: typeof sel = null) => {
    pickSel(next)
    setMentionIndex(0)
    setDraft(draftKey, value)
    if (target && value !== "" && editing === null) sendTyping(session, target)
  }
  const pickMention = (handle: string) => q && change(applyMention(draft, q.start, handle))
  const format = (f: Format) => {
    const at = sel ?? { start: draft.length, end: draft.length, x: 0, y: 0 }
    const r = applyFormat(draft, at, f)
    change(r.text, { ...at, ...r.sel })
  }
  const pickEmoji = (char: string) => {
    const r = insertAt(draft, sel, char)
    change(r.text, { x: sel?.x ?? 0, y: sel?.y ?? 0, ...r.sel })
    const recentEmoji = pushRecent(recent, char)
    setUi({ recentEmoji })
  }
  /** Puts a sticker's `:name:` in the draft: at the caret, or over what was typed from `start` on. */
  const insertSticker = (sticker: Sticker, start: number | null = null, after = "") => {
    const name = pickName(sticker, picks)
    setUi((u) => ({ stickerPicks: { ...u.stickerPicks, [draftKey]: { ...picks, [name]: sticker } } }))
    const at = start === null ? sel : { start, end: draft.length }
    const r = insertAt(draft, at, `:${name}:${after}`)
    change(r.text, { x: sel?.x ?? 0, y: sel?.y ?? 0, ...r.sel })
  }
  const sendBig = (sticker: Sticker) => {
    if (sendSticker(session, draftKey, sticker, toast)) setEmojiOpen(false)
  }
  /** From the panel: big when there is nothing written, else into the text. */
  const pickSticker = (sticker: Sticker) => (draft.trim() === "" && editing === null ? sendBig(sticker) : insertSticker(sticker))
  /** From the strip: big in place of a lone emoji, else in the emoji's place. */
  const pickSuggested = (sticker: Sticker, start: number) => {
    if (editing !== null || draft.slice(0, start).trim() !== "") return insertSticker(sticker, start, " ")
    change("")
    sendBig(sticker)
  }
  const submit = () => {
    if (editing !== null) return saveEdit()
    if (submitDraft(session, draftKey, toast)) pickSel(null)
  }
  const escape = () => {
    if (emojiOpen) setEmojiOpen(false)
    else if (full) setUi({ fullEditor: null })
    else if (editing !== null) cancelEdit()
    else if (getUi().startingThread === draftKey) setUi({ startingThread: null })
    else if (getUi().replyingTo[draftKey]) setReplyTo(draftKey, null)
    else return false
    return true
  }

  const emoji = (
    <IconButton
      label={t("emoji")}
      icon="smile"
      size={18}
      className="h-9 w-9 shrink-0"
      aria-expanded={emojiOpen ? "true" : "false"}
      aria-haspopup="dialog"
      onMouseDown={keepFocus}
      onClick={() => setEmojiOpen(!emojiOpen)}
    />
  )
  const disabled = body === "" || overLimit(body)
  const send = (
    <Tooltip label={editing !== null ? t("common.save") : full ? t("sendCmdEnter") : t("sendEnter")}>
      <button
        type="button"
        aria-label={t(editing === null ? "composer.send" : "common.save")}
        disabled={disabled}
        onMouseDown={keepFocus}
        onClick={submit}
        className={
          full
            ? "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-40"
            : // Its own glass circle beside the pill (Telegram); filled with the accent once there's something to send.
              "glass glass-send inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--muted)] transition-colors"
        }
      >
        <Icon name={editing === null ? "send" : "check"} size={editing === null ? 17 : 20} />
      </button>
    </Tooltip>
  )
  const attach = editing === null ? <Attach draftKey={draftKey} drop={p.threadRootId === null} /> : null
  // An empty composer's circle is the mic (hold to record), as in Telegram.
  const mic =
    draft.trim() === "" && !full && editing === null ? (
      <VoiceButton
        onState={setRecording}
        onSend={(voice) => sendContent(session, draftKey, { files: [voice] }, "", toast)}
      />
    ) : null
  const expand = (
    <IconButton
      label={full ? t("collapseEditor") : t("expandEditor")}
      icon={full ? "collapse" : "expand"}
      size={16}
      className="h-9 w-9 shrink-0"
      onClick={() => setUi({ fullEditor: full ? null : draftKey })}
    />
  )
  const tool = (x: FormatTool) => (
    <Tooltip key={x.format} label={x.keys ? `${t(x.label)} (${x.keys})` : t(x.label)}>
      <button
        type="button"
        aria-label={t(x.label)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-2)] hover:bg-[var(--hover)]"
        onMouseDown={keepFocus}
        onClick={() => format(x.format)}
      >
        <Icon name={x.icon} size={16} />
      </button>
    </Tooltip>
  )
  const editor = (
    <LiveEditor
      draftKey={draftKey}
      text={draft}
      sel={sel && { start: sel.start, end: sel.end }}
      picking={total > 0}
      multiline={full}
      placeholder={p.placeholder ?? placeholder}
      listId={total > 0 ? listId : null}
      focus={focus}
      className={cn(
        "md-editor min-w-0 flex-1 overflow-y-auto py-1.5 text-[15px] leading-6 break-words whitespace-pre-wrap max-md:text-[17px] max-md:leading-[26px] outline-none focus-visible:outline-none",
        full ? "min-h-[40vh] max-h-[65vh] px-1" : "max-h-48 min-h-9",
      )}
      stickersIn={(text) =>
        stickerTokens(text, picks, lib).map((x) => ({ from: x.start, to: x.end, kind: "sticker" as const }))
      }
      onInput={(text) => change(text)}
      onSelect={(start, end, x, y) => pickSel({ start, end, x, y })}
      onFormat={format}
      onKey={(key) => {
        if (key === "ArrowUp" && total === 0 && draft === "" && target) {
          const last = lastEditable(store, target.conversationId, target.threadRootId)
          if (last && editing === null) startEdit(last, placeKey)
          return
        }
        if (total === 0) return
        if (key === "ArrowDown") return setMentionIndex((index + 1) % total)
        if (key === "ArrowUp") return setMentionIndex((index - 1 + total) % total)
        pickAt(index)
      }}
      onSubmit={submit}
      onEscape={escape}
    />
  )
  const menu =
    sel && sel.start < sel.end && !full ? (
      <div
        role="toolbar"
        aria-label={t("format.bar")}
        className="absolute z-30 flex -translate-x-1/2 -translate-y-full items-center gap-0.5 rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-0.5 shadow-[var(--shadow)]"
        style={{ left: Math.max(90, sel.x), top: sel.y - 6 }}
      >
        {INLINE_TOOLS.map(tool)}
      </div>
    ) : null
  // A click anywhere else closes the panel; the composer sits above this so its own clicks still land.
  const outside = emojiOpen && web ? <div className="fixed inset-0 z-10" onClick={() => setEmojiOpen(false)} /> : null
  const panel = (
    <EmojiPanel onEmoji={pickEmoji} onSticker={pickSticker} hold={{ big: sendBig, inText: (x) => insertSticker(x) }} />
  )
  const docked = emojiOpen && !web ? <DockedPanel onClose={() => setEmojiOpen(false)}>{panel}</DockedPanel> : null
  const form = (
    <div className={cn(full ? "relative flex flex-col gap-2" : "relative flex items-end gap-2", emojiOpen && "z-20")}>
      {full ? (
        <>
          <div
            role="toolbar"
            aria-label={t("formatting")}
            className="flex flex-wrap items-center gap-0.5 border-b border-[var(--rule)] pb-2"
          >
            {INLINE_TOOLS.map(tool)}
            <span className="mx-1 h-5 w-px bg-[var(--rule)]" />
            {BLOCK_TOOLS.map(tool)}
            <span className="mx-1 h-5 w-px bg-[var(--rule)]" />
            {emoji}
            {attach}
            <span className="flex-1" />
            {expand}
          </div>
          {editor}
          <div className="flex items-center justify-end gap-2">
            {alsoSend ? (
              <div className="me-auto">
                <AlsoSend label={alsoSend} />
              </div>
            ) : null}
            {/* A keyboard shortcut: phones have no ⌘. */}
            {process.env.ONE_PLATFORM === "web" ? (
              <span className="text-xs text-[var(--muted)]">{t("cmdEnterToSend")}</span>
            ) : null}
            {send}
          </div>
        </>
      ) : (
        <>
          {/* A floating glass pill: emoji, the text, attach, expand; the send (or mic) circle sits beside it. */}
          {recording ? <RecordingStrip r={recording} /> : null}
          <div
            data-glass=""
            className={cn(
              "glass relative flex min-h-12 min-w-0 flex-1 flex-col rounded-3xl p-1.5",
              // A focus ring is a keyboard cue; on a phone the caret is enough.
              process.env.ONE_PLATFORM === "web" && "focus-within:outline-2 focus-within:outline-[var(--accent)]",
              recording && "hidden",
            )}
          >
            <GlassFill radius={24} strong />
            <div className="flex min-w-0 items-end gap-1">
              {emoji}
              {editor}
              {attach}
              {expand}
            </div>
            {alsoSend ? (
              <div className="mx-2 mb-0.5 border-t border-[var(--rule)] pt-1.5">
                <AlsoSend label={alsoSend} />
              </div>
            ) : null}
          </div>
          {mic ?? send}
        </>
      )}
      {menu}
      {emojiOpen && web ? (
        <div
          role="dialog"
          aria-label={t("emoji")}
          className={cn(
            "absolute start-0 z-30 flex h-96 w-[min(100%,360px)] flex-col overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--bg)] shadow-[var(--shadow)]",
            full ? "top-12" : "bottom-full mb-2",
          )}
        >
          {panel}
        </div>
      ) : null}
    </div>
  )
  const tooLong = tooLongWords(body)
  // Without the room's right to write here, a line in place of the composer (SPEC permissions §A).
  const rootReplies = p.threadRootId ? (findMessage(store, p.threadRootId)?.replyCount ?? 0) : 0
  const writeFlag = p.threadRootId ? (rootReplies > 0 ? "SendInThreads" : "CreateThreads") : "SendMessages"
  if (!canIn(store, p.conversationId, writeFlag))
    return (
      <div className="shrink-0 px-3 pb-3">
        <p
          role="status"
          data-glass=""
          className="glass relative flex min-h-12 items-center justify-center gap-2 rounded-3xl px-4 text-center text-sm text-[var(--muted)]"
        >
          <GlassFill radius={24} strong />
          <Icon name="lock" size={15} />
          {t(
            p.threadRootId
              ? "perm.cantReply"
              : roomOfConversation(store, p.conversationId)?.kind === "announcements"
                ? "announce.locked"
                : "perm.cantSend",
          )}
        </p>
      </div>
    )
  return (
    <div className="relative shrink-0 px-3 pb-3">
      {total > 0 ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={t(
            stickers.length > 0 ? "stickers.tab" : skills.length > 0 ? "composer.skills" : "composer.mention",
          )}
          className="absolute inset-x-3 bottom-full z-40 mb-1 overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--bg)] py-1 shadow-[var(--shadow)]"
        >
          {groupCands.map((g, i) => (
            <li key={`g:${g.kind}:${g.name}`}>
              <button
                type="button"
                role="option"
                aria-selected={i === index ? "true" : "false"}
                className={cn(
                  "flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm",
                  i === index ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]",
                )}
                onMouseDown={keepFocus}
                onClick={() => pickAt(i)}
              >
                <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)]">
                  {g.role ? <RoleDot role={g.role} /> : <Icon name={g.kind === "room" ? "hash" : "users"} size={14} />}
                </span>
                <span
                  dir="auto"
                  className="font-medium"
                  style={g.role && roleHex(g.role.color) ? { color: roleInk(g.role) } : undefined}
                >
                  @{g.name}
                </span>
                <span className="ms-auto truncate text-xs text-[var(--muted)]">
                  {t(
                    g.kind === "role"
                      ? "perm.mention.role"
                      : g.kind === "room"
                        ? "perm.mention.room"
                        : "perm.mention.everyone",
                  )}
                </span>
              </button>
            </li>
          ))}
          {roomCands.map((r, j) => {
            const i = j + groupCands.length
            return (
              <li key={`r:${r.id}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === index ? "true" : "false"}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm",
                    i === index ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]",
                  )}
                  onMouseDown={keepFocus}
                  onClick={() => pickAt(i)}
                >
                  <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)]">
                    {r.icon ?? <Icon name="hash" size={14} />}
                  </span>
                  <span dir="auto" className="font-medium">
                    @{r.name}
                  </span>
                  <span className="ms-auto truncate text-xs text-[var(--muted)]">{t("composer.roomLink")}</span>
                </button>
              </li>
            )
          })}
          {candidates.map((w, j) => {
            const i = j + groupCands.length + roomCands.length
            return (
              <li key={w.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === index ? "true" : "false"}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm",
                    i === index ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]",
                  )}
                  onMouseDown={keepFocus}
                  onClick={() => pickAt(i)}
                >
                  <WhoAvatar who={w} size={26} />
                  <span dir="auto" className="font-medium">
                    {w.name}
                  </span>
                  {w.bot ? <BotBadge /> : null}
                  <span dir="ltr" className="text-[var(--muted)]">
                    @{w.handle}
                  </span>
                  {w.guest ? <span className="ms-auto text-xs text-[var(--muted)]">{t("composer.guest")}</span> : null}
                </button>
              </li>
            )
          })}
          {skills.map((sk, j) => {
            const i = j + groupCands.length + roomCands.length + candidates.length
            return (
              <li key={`s:${sk.name}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === index ? "true" : "false"}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-3 py-2 text-start text-sm",
                    i === index ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]",
                  )}
                  onMouseDown={keepFocus}
                  onClick={() => pickAt(i)}
                >
                  <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)]">
                    <Icon name="wrench" size={14} />
                  </span>
                  <span dir="ltr" className="shrink-0 font-medium">
                    ${sk.name}
                  </span>
                  {sk.description ? (
                    <span dir="auto" className="min-w-0 truncate text-[var(--muted)]">
                      {sk.description}
                    </span>
                  ) : null}
                  <span dir="auto" className="ms-auto shrink-0 text-xs text-[var(--muted)]">
                    {sk.botName}
                  </span>
                </button>
              </li>
            )
          })}
          {stickers.map((x, j) => {
            const i = j + groupCands.length + roomCands.length + candidates.length + skills.length
            return (
              <li key={x.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === index ? "true" : "false"}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-3 py-1.5 text-start text-sm",
                    i === index ? "bg-[var(--selected)]" : "hover:bg-[var(--hover)]",
                  )}
                  onMouseDown={keepFocus}
                  onClick={() => pickAt(i)}
                >
                  <StickerPicture sticker={x} size={30} />
                  <span dir="ltr" className="min-w-0 truncate font-medium">
                    :{x.name}:
                  </span>
                  <span className="ms-auto shrink-0">{x.tags.join(" ")}</span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
      {byEmoji && total === 0 && !emojiOpen && !full ? (
        <div
          role="group"
          aria-label={t("stickers.suggested")}
          data-sticker-suggestions=""
          data-glass=""
          className="glass enter-rise relative mb-2 flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-[20px] p-1.5 [scrollbar-width:none]"
        >
          <GlassFill radius={20} strong />
          {byEmoji.stickers.map((x) => (
            <StickerButton
              key={x.id}
              sticker={x}
              size={52}
              keepFocus
              className="relative h-[60px] w-[60px] shrink-0"
              onClick={() => pickSuggested(x, byEmoji.start)}
            />
          ))}
        </div>
      ) : null}
      {full ? null : <Strips draftKey={draftKey} store={store} dir={dir} />}
      {tooLong ? (
        <p role="alert" className="px-1 text-sm text-[var(--danger)]">
          {tooLong}
        </p>
      ) : null}
      {full ? (
        // The full editor: a large panel over the page; the draft is the same one.
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          {/* A click outside the panel collapses it back into the composer; the draft stays. */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-black/40"
            onClick={() => setUi({ fullEditor: null })}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("writeMessage")}
            className="relative flex w-full max-w-3xl flex-col rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-3 shadow-[var(--shadow)]"
          >
            {/* In the dialog, so the overlay doesn't hide which message this replies to. */}
            {outside}
            <Strips draftKey={draftKey} store={store} dir={dir} />
            {form}
            {docked}
          </div>
        </div>
      ) : (
        <>
          {outside}
          {form}
          {docked}
        </>
      )}
    </div>
  )
}

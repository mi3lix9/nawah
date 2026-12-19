// The web's `Composer`: @mention autocomplete, "Also send to …", the length limit, editing a message and
// "Replying to …".
import {
  applyMention,
  botWho,
  directory,
  contactIds,
  mentionCandidates,
  mentionQuery,
  overLimit,
  tooLongWords,
  type Who,
  whoOf,
  messageText,
  canIn,
  groupMentionCandidates,
  roleHex,
  type Store,
} from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { RoleDot, useRoles } from "../group/roles.tsx"
import { router, useFocusEffect } from "expo-router"
import { type Ref, useCallback, useEffect, useRef, useState } from "react"
import Animated, { LinearTransition } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Pressable, StyleSheet, Text, type TextInputInstance, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toast } from "../../components/toast.tsx"
import { MemberAvatar } from "../photo/photo.tsx"
import { BotBadge, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"
import { EmojiPanel, EmojiToggle, useEmojiPanel } from "./emoji-panel.tsx"
import { useActions } from "./hooks.ts"
import { glass, tap } from "./motion.tsx"
import { draftKey, drafts, sentFromEditor } from "./local.ts"
import { oneLine } from "./logic.ts"
import { FormatBar, MarkdownInput, useFormatting } from "./markdown-input.tsx"
import { type AttachSend, AttachSheet } from "./attach/sheet.tsx"
import { MicButton, RecordingStrip, useVoice } from "./composer/voice.tsx"

export interface Editing {
  readonly messageId: string
  readonly body: string
}

/** The room a conversation is, with its Group; undefined for a Chat. */
const roomOfConversation = (store: Store, conversationId: string) => {
  for (const view of Object.values(store.groups)) {
    const room = view.rooms.find((r) => r.room.conversationId === conversationId)
    if (room) return { groupId: view.group.id as string, roomId: room.room.id as string }
  }
  return undefined
}

/** A Thread's root wherever it's loaded (a main flow or a threads list). */
const findRootIn = (store: Store, rootId: string) => {
  for (const list of [...Object.values(store.messages), ...Object.values(store.threadLists)]) {
    const m = list.find((x) => x.id === rootId)
    if (m) return m
  }
  return undefined
}

export const Composer = (p: {
  conversationId: string
  threadRootId: string | null
  placeholder: string
  alsoSendLabel: string | null
  editing: Editing | null
  onEditDone: () => void
  /** The message this draft replies to, quoted above the input until sent or cancelled. */
  replyTo: Message | null
  onReplyDone: () => void
  inputRef?: Ref<TextInputInstance>
}) => {
  const c = useColors()
  const { store } = useSessionState()
  const inset = useSafeAreaInsets().bottom
  const actions = useActions()
  const key = draftKey(p.conversationId, p.threadRootId)
  const [draft, setDraftState] = useState(() => drafts.get(key) ?? "")
  const [alsoSend, setAlsoSend] = useState(false)
  const [editBody, setEditBody] = useState<string | null>(null)
  const lastTyping = useRef(0)
  const editing = p.editing
  // A new edit target loads its text; Cancel or Save clears it.
  const [editFor, setEditFor] = useState<string | null>(null)
  if (editing && editFor !== editing.messageId) {
    setEditFor(editing.messageId)
    setEditBody(editing.body)
  } else if (!editing && editFor !== null) {
    setEditFor(null)
    setEditBody(null)
  }
  const text = editing ? (editBody ?? "") : draft
  // Back from the full editor: it wrote the draft, or sent it and cleared it (then "Also send" starts off, as after Send).
  useFocusEffect(
    useCallback(() => {
      const d = drafts.get(key) ?? ""
      setDraftState(d)
      if (d === "") setAlsoSend(false)
      if (sentFromEditor.delete(key)) p.onReplyDone()
    }, [key]),
  )

  const setDraft = (v: string) => {
    if (editing) return setEditBody(v)
    setDraftState(v)
    drafts.set(key, v)
    // One typing ping per 3 s while typing (SPEC: Typing).
    if (v !== "" && Date.now() - lastTyping.current > 3000) {
      lastTyping.current = Date.now()
      void actions.typing(p.conversationId, p.threadRootId)
    }
  }

  const members = (() => {
    const view = store.conversations[p.conversationId]
    if (!view) return [] as ReadonlyArray<Who>
    const dir = directory(store)
    return [
      ...view.members.people.map((x) => whoOf(dir, x.person.id)),
      ...view.members.bots.map((b) => whoOf(dir, b.bot.id)),
    ]
  })()
  const q = editing ? null : mentionQuery(draft)
  // Bots that may answer here as guests, for the @query being typed (`bots.guests`).
  const session = useSession()
  const [guests, setGuests] = useState({ key: "", bots: [] as ReadonlyArray<Who> })
  const guestKey = q ? `${p.conversationId}:${q.query}` : ""
  useEffect(() => {
    if (!q) return
    const query = q.query
    const timer = setTimeout(
      () =>
        session.call("bots.guests", { conversationId: p.conversationId as never, query, limit: 5 }).then(
          (bots) => setGuests({ key: guestKey, bots: bots.map(botWho) }),
          () => {}, // the picker keeps the members
        ),
      150,
    )
    return () => clearTimeout(timer)
  }, [guestKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const candidates = q
    ? mentionCandidates(
        members,
        q.query,
        store.me?.person.id ?? null,
        guests.key === guestKey ? guests.bots : [],
        contactIds(store),
      )
    : []
  // @everyone, @room and roles, in a room where I may use them (above people and Bots).
  const room = roomOfConversation(store, p.conversationId)
  useRoles(room?.groupId ?? "")
  const groupCands = q && room ? groupMentionCandidates(store, room.groupId, room.roomId, q.query).slice(0, 6) : []

  const submit = () => {
    const body = text.trim()
    if (body === "" || overLimit(body)) return
    tap()
    if (editing) {
      const id = editing.messageId
      p.onEditDone()
      void actions.edit(id, body).catch((e: Error) => toast(e.message))
      return
    }
    setDraft("")
    lastTyping.current = 0
    const also = p.threadRootId !== null && alsoSend
    setAlsoSend(false)
    const replyToId = p.replyTo?.id ?? null
    p.onReplyDone()
    void actions.send({
      conversationId: p.conversationId,
      body,
      threadRootId: p.threadRootId,
      alsoSentToRoom: also,
      replyToId,
    })
  }

  const [attachOpen, setAttachOpen] = useState(false)
  /** A voice message or what the attach sheet sends: into this flow, as a reply when one is set. */
  const sendAttached = (x: AttachSend) => {
    const replyToId = p.replyTo?.id ?? null
    p.onReplyDone()
    void actions.send({
      conversationId: p.conversationId,
      threadRootId: p.threadRootId,
      alsoSentToRoom: false,
      replyToId,
      ...x,
    })
  }
  const voice = useVoice((v) => sendAttached({ body: "", files: [v] }))
  const recording = voice.live !== null

  const formatting = useFormatting(text, setDraft)
  const emoji = useEmojiPanel(text, setDraft, formatting)
  // The gesture bar's height while neither the keyboard nor the panel covers it.
  const bottom = emoji.covered ? 0 : inset
  const selected = formatting.sel.end > formatting.sel.start
  const tooLong = tooLongWords(text)
  const canSend = text.trim() !== "" && !overLimit(text)
  // Without the room's right to write here, a line in place of the composer (SPEC permissions §A).
  const root = p.threadRootId ? findRootIn(store, p.threadRootId) : undefined
  const writeFlag = p.threadRootId ? ((root?.replyCount ?? 0) > 0 ? "SendInThreads" : "CreateThreads") : "SendMessages"
  if (!canIn(store, p.conversationId, writeFlag))
    return (
      <View style={[s.wrap, { paddingBottom: 12 + bottom }]}>
        <View accessibilityRole="text" style={[s.pill, s.denied, glass(c, 0.95)]}>
          <Icon name="lock" size={15} color={c.muted} />
          <Text style={{ color: c.muted, fontSize: 14 }}>{t(p.threadRootId ? "perm.cantReply" : "perm.cantSend")}</Text>
        </View>
      </View>
    )
  return (
    <View style={[s.wrap, { paddingBottom: emoji.open ? 0 : 12 + bottom }]}>
      {candidates.length + groupCands.length > 0 ? (
        <View
          accessibilityLabel={t("composer.mention")}
          style={[s.mentions, { borderColor: c.rule, backgroundColor: c.bg }]}
        >
          {groupCands.map((g) => (
            <Pressable
              key={`g:${g.kind}:${g.name}`}
              accessibilityRole="button"
              onPress={() => q && setDraft(applyMention(draft, q.start, g.name))}
              style={({ pressed }) => [s.mention, pressed && { backgroundColor: c.selected }]}
            >
              <View style={[s.groupMention, { backgroundColor: c.surface2 }]}>
                {g.role ? (
                  <RoleDot role={g.role} />
                ) : (
                  <Icon name={g.kind === "room" ? "hash" : "users"} size={14} color={c.muted} />
                )}
              </View>
              <Text style={[s.mentionName, { color: (g.role && roleHex(g.role.color)) || c.ink }]}>@{g.name}</Text>
              <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, marginStart: "auto", flexShrink: 1 }}>
                {t(
                  g.kind === "role"
                    ? "perm.mention.role"
                    : g.kind === "room"
                      ? "perm.mention.room"
                      : "perm.mention.everyone",
                )}
              </Text>
            </Pressable>
          ))}
          {candidates.map((w) => (
            <Pressable
              key={w.id}
              accessibilityRole="button"
              onPress={() => q && setDraft(applyMention(draft, q.start, w.handle))}
              style={({ pressed }) => [s.mention, pressed && { backgroundColor: c.selected }]}
            >
              <MemberAvatar member={w} name={w.name} color={w.color} bot={w.bot} size={26} />
              <Text style={[s.mentionName, { color: c.ink }]}>{w.name}</Text>
              {w.bot ? <BotBadge /> : null}
              <Text style={[s.mentionName, { color: c.muted, fontWeight: "400" }]}>@{w.handle}</Text>
              {w.guest ? (
                <Text style={{ color: c.muted, fontSize: 12, marginStart: "auto" }}>{t("composer.guest")}</Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      {!editing && p.replyTo ? (
        <View accessibilityLabel={t("body.reply")} style={[s.strip, { backgroundColor: c.surface2 }]}>
          <View style={[s.stripBar, { backgroundColor: c.accent }]} />
          <Icon name="reply" size={16} color={c.ink2} />
          <View style={s.replyWords}>
            <Text numberOfLines={1} style={[s.stripName, { color: c.accent }]}>
              {t("composer.replyingTo", { name: whoOf(directory(store), p.replyTo.authorId).name })}
            </Text>
            <Text numberOfLines={1} style={[s.stripText, { color: c.ink2 }]}>
              {oneLine(messageText(p.replyTo))}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("composer.cancelReply")}
            onPress={p.onReplyDone}
            hitSlop={8}
            style={s.stripClose}
          >
            <Icon name="close" size={16} color={c.ink2} />
          </Pressable>
        </View>
      ) : null}
      <View style={s.row}>
        <Animated.View layout={LinearTransition.duration(160)} style={[s.pill, glass(c, 0.95)]}>
          {editing ? (
            <View style={s.editBar}>
              <Icon name="edit" size={15} color={c.accent} />
              <Text style={[s.editWords, { color: c.accent }]}>{t("composer.edit")}</Text>
              <Pressable accessibilityRole="button" onPress={p.onEditDone} hitSlop={8}>
                <Text style={[s.editWords, { color: c.ink2 }]}>{t("common.cancel")}</Text>
              </Pressable>
            </View>
          ) : null}
          {tooLong ? (
            <Text accessibilityRole="alert" style={[s.tooLong, { color: c.danger }]}>
              {tooLong}
            </Text>
          ) : null}
          {recording ? (
            <RecordingStrip ms={voice.live!.ms} slide={voice.slide} />
          ) : (
            <View style={s.box}>
              <EmojiToggle open={emoji.open} onPress={emoji.toggle} />
              <MarkdownInput
                inputRef={p.inputRef}
                value={text}
                onChangeText={setDraft}
                placeholder={editing ? t("composer.edit") : p.placeholder}
                formatting={formatting}
                style={s.input}
              />
              {editing ? null : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("attach.open")}
                  hitSlop={6}
                  onPress={() => {
                    tap()
                    setAttachOpen(true)
                  }}
                  style={s.expand}
                >
                  <Icon name="attach" size={20} color={c.ink2} />
                </Pressable>
              )}
              {editing ? null : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("composer.fullEditor")}
                  hitSlop={6}
                  onPress={() =>
                    router.push({
                      pathname: "/compose",
                      params: {
                        conversationId: p.conversationId,
                        threadRootId: p.threadRootId ?? "",
                        placeholder: p.placeholder,
                        alsoSend: alsoSend ? "1" : "",
                        replyToId: p.replyTo?.id ?? "",
                      },
                    })
                  }
                  style={s.expand}
                >
                  <Icon name="expand" size={16} color={c.ink2} />
                </Pressable>
              )}
            </View>
          )}
          {!editing && p.alsoSendLabel && p.threadRootId ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: alsoSend }}
              onPress={() => setAlsoSend(!alsoSend)}
              style={[s.also, { borderTopColor: c.rule }]}
            >
              <View
                style={[
                  s.box16,
                  alsoSend
                    ? { borderColor: c.accent, backgroundColor: c.accent }
                    : { borderColor: c.ruleStrong, backgroundColor: c.bg },
                ]}
              >
                {alsoSend ? <Icon name="check" size={12} color={c.accentInk} /> : null}
              </View>
              <Text style={[s.alsoText, { color: c.ink2 }]}>{p.alsoSendLabel}</Text>
            </Pressable>
          ) : null}
        </Animated.View>
        {/* Its own glass circle beside the pill (Telegram); filled with the accent once there's something to send. An
            empty composer holds the mic there instead. */}
        {!editing && (text.trim() === "" || recording) ? (
          <MicButton voice={voice} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={editing ? t("common.save") : t("composer.send")}
            disabled={!canSend}
            onPress={submit}
            style={({ pressed }) => [
              s.send,
              canSend ? { backgroundColor: c.accent } : glass(c),
              pressed && { opacity: 0.7 },
            ]}
          >
            <Icon name={editing ? "check" : "send"} size={17} color={canSend ? c.accentInk : c.muted} />
          </Pressable>
        )}
      </View>
      {/* Under the box, above the keyboard: Android's own Cut/Copy menu opens above the selection. */}
      {selected ? <FormatBar floating onFormat={formatting.apply} /> : null}
      {emoji.open ? <EmojiPanel {...emoji.panel} bottom={inset} /> : null}
      <AttachSheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        store={store}
        conversationId={p.conversationId}
        onSend={sendAttached}
      />
    </View>
  )
}

const s = StyleSheet.create({
  denied: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, flex: 1 },
  groupMention: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  // Web: px-3 pb-3; the pill is glass, rounded-3xl, p-1.5, min-h-12; the send circle is 48.
  wrap: { paddingHorizontal: 12, paddingTop: 4 },
  mentions: { borderWidth: 1, borderRadius: 8, paddingVertical: 4, marginBottom: 4, overflow: "hidden" },
  mention: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  mentionName: { fontSize: 14, fontWeight: "500" },
  editBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 2,
    paddingBottom: 4,
  },
  editWords: { fontSize: 14, fontWeight: "500" },
  // Web `ReplyStrip`: rounded-md surface-2, an accent bar at the start, 13 px words.
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 6,
    marginBottom: 6,
    paddingVertical: 6,
    paddingStart: 12,
    paddingEnd: 4,
  },
  stripBar: { position: "absolute", top: 4, bottom: 4, start: 4, width: 3, borderRadius: 999 },
  stripName: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  stripText: { fontSize: 13, lineHeight: 18 },
  stripClose: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  replyWords: { flex: 1, minWidth: 0 },
  also: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 8,
    marginBottom: 2,
    paddingTop: 6,
    borderTopWidth: 1,
  },
  box16: { width: 16, height: 16, borderWidth: 1, borderRadius: 4, alignItems: "center", justifyContent: "center" },
  alsoText: { fontSize: 13 },
  tooLong: { paddingHorizontal: 8, paddingBottom: 4, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  pill: { flex: 1, minWidth: 0, minHeight: 48, borderRadius: 24, padding: 6, overflow: "hidden" },
  box: { flexDirection: "row", alignItems: "flex-end", gap: 4 },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 36,
    fontSize: 15,
    lineHeight: 24,
    paddingVertical: 6,
    paddingHorizontal: 0,
    maxHeight: 192,
  },
  expand: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
})

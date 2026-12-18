// The web's `Composer`: @mention autocomplete, "Also send to …", the length limit, editing a message and
// "Replying to …".
import {
  applyMention,
  botWho,
  directory,
  mentionCandidates,
  mentionQuery,
  overLimit,
  tooLongWords,
  type Who,
  whoOf,
  messageText,
} from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { router, useFocusEffect } from "expo-router"
import { type Ref, useCallback, useEffect, useRef, useState } from "react"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Pressable, StyleSheet, Switch, Text, type TextInputInstance, View } from "react-native"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { toast } from "../../components/toast.tsx"
import { MemberAvatar } from "../photo/photo.tsx"
import { BotBadge, Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"
import { EmojiPanel, EmojiToggle, useEmojiPanel } from "./emoji-panel.tsx"
import { useActions } from "./hooks.ts"
import { draftKey, drafts, sentFromEditor } from "./local.ts"
import { oneLine } from "./logic.ts"
import { FormatBar, MarkdownInput, useFormatting } from "./markdown-input.tsx"

export interface Editing {
  readonly messageId: string
  readonly body: string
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
    ? mentionCandidates(members, q.query, store.me?.person.id ?? null, guests.key === guestKey ? guests.bots : [])
    : []

  const submit = () => {
    const body = text.trim()
    if (body === "" || overLimit(body)) return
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

  const formatting = useFormatting(text, setDraft)
  const emoji = useEmojiPanel(text, setDraft, formatting)
  // The gesture bar's height while neither the keyboard nor the panel covers it.
  const bottom = emoji.covered ? 0 : inset
  const selected = formatting.sel.end > formatting.sel.start
  const tooLong = tooLongWords(text)
  return (
    <View style={[s.wrap, { borderColor: c.rule, backgroundColor: c.bg, paddingBottom: emoji.open ? 0 : 10 + bottom }]}>
      {candidates.length > 0 ? (
        <View
          accessibilityLabel={t("composer.mention")}
          style={[s.mentions, { borderColor: c.rule, backgroundColor: c.bg }]}
        >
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
              <Text style={{ color: c.muted, fontSize: 14 }}>@{w.handle}</Text>
              {w.guest ? (
                <Text style={{ color: c.muted, fontSize: 12, marginStart: "auto" }}>{t("composer.guest")}</Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      {editing ? (
        <View style={s.editBar}>
          <Icon name="edit" size={15} color={c.accent} />
          <Text style={[s.editWords, { color: c.accent }]}>{t("composer.edit")}</Text>
          <Pressable accessibilityRole="button" onPress={p.onEditDone} hitSlop={8}>
            <Text style={[s.editWords, { color: c.ink2 }]}>{t("common.cancel")}</Text>
          </Pressable>
        </View>
      ) : null}
      {!editing && p.replyTo ? (
        <View accessibilityLabel={t("body.reply")} style={[s.replyBar, { borderColor: c.accent }]}>
          <View style={s.replyWords}>
            <Text numberOfLines={1} style={[s.editWords, { color: c.accent }]}>
              {t("composer.replyingTo", { name: whoOf(directory(store), p.replyTo.authorId).name })}
            </Text>
            <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 }}>
              {oneLine(messageText(p.replyTo))}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("composer.cancelReply")}
            onPress={p.onReplyDone}
            hitSlop={8}
          >
            <Icon name="close" size={18} color={c.muted} />
          </Pressable>
        </View>
      ) : null}
      {!editing && p.alsoSendLabel && p.threadRootId ? (
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: alsoSend }}
          onPress={() => setAlsoSend(!alsoSend)}
          style={s.also}
        >
          <Switch value={alsoSend} onValueChange={setAlsoSend} trackColor={{ true: c.accent }} />
          <Text style={{ color: c.ink2, fontSize: 14 }}>{p.alsoSendLabel}</Text>
        </Pressable>
      ) : null}
      {tooLong ? (
        <Text accessibilityRole="alert" style={[s.tooLong, { color: c.danger }]}>
          {tooLong}
        </Text>
      ) : null}
      <View style={[s.box, { borderColor: c.ruleStrong, backgroundColor: c.bg }]}>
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
            <Icon name="expand" size={16} color={c.muted} />
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={editing ? t("common.save") : t("composer.send")}
          disabled={text.trim() === "" || overLimit(text)}
          onPress={submit}
          style={({ pressed }) => [
            s.send,
            { backgroundColor: c.accent },
            (text.trim() === "" || overLimit(text) || pressed) && { opacity: 0.4 },
          ]}
        >
          <Icon name={editing ? "check" : "send"} size={17} color={c.accentInk} />
        </Pressable>
      </View>
      {/* Under the box, above the keyboard: Android's own Cut/Copy menu opens above the selection. */}
      {selected ? <FormatBar floating onFormat={formatting.apply} /> : null}
      {emoji.open ? <EmojiPanel {...emoji.panel} bottom={inset} /> : null}
    </View>
  )
}

const s = StyleSheet.create({
  wrap: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10 },
  mentions: { borderWidth: 1, borderRadius: 16, paddingVertical: 4, marginBottom: 6, overflow: "hidden" },
  mention: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  mentionName: { fontSize: 14, fontWeight: "500" },
  editBar: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4, paddingBottom: 6 },
  editWords: { fontSize: 14, fontWeight: "500" },
  replyBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderStartWidth: 3,
    marginHorizontal: 4,
    marginBottom: 6,
    paddingStart: 10,
  },
  replyWords: { flex: 1, minWidth: 0 },
  also: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 2, paddingBottom: 4 },
  tooLong: { paddingHorizontal: 4, paddingBottom: 4, fontSize: 14 },
  box: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    borderWidth: 1,
    borderRadius: 24,
    paddingStart: 6,
    paddingEnd: 6,
    paddingVertical: 6,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 22,
    paddingVertical: 6,
    paddingHorizontal: 0,
    maxHeight: 160,
  },
  expand: { width: 28, height: 36, alignItems: "center", justifyContent: "center" },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
})

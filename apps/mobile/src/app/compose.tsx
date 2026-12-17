import { overLimit, tooLongWords } from "@nawah/client"
import { router, Stack, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Icon } from "../components/ui.tsx"
import { useActions } from "../features/conversation/hooks.ts"
import { draftKey, drafts, sentFromEditor } from "../features/conversation/local.ts"
import { FormatBar, MarkdownInput, useFormatting } from "../features/conversation/markdown-input.tsx"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

/** The full editor: the composer's draft with room to write and every format. Back keeps the draft. */
export default function Compose() {
  const p = useLocalSearchParams<{
    conversationId: string
    threadRootId: string
    placeholder: string
    alsoSend: string
    replyToId: string
  }>()
  const c = useColors()
  const actions = useActions()
  const bottom = useSafeAreaInsets().bottom
  const threadRootId = p.threadRootId || null
  const key = draftKey(p.conversationId, threadRootId)
  const [text, setTextState] = useState(() => drafts.get(key) ?? "")
  const setText = (v: string) => (setTextState(v), drafts.set(key, v))
  const formatting = useFormatting(text, setText)
  const body = text.trim()
  const canSend = body !== "" && !overLimit(body)
  const send = () => {
    if (!canSend) return
    drafts.set(key, "")
    sentFromEditor.add(key)
    router.back()
    void actions.send({
      conversationId: p.conversationId,
      body,
      threadRootId,
      alsoSentToRoom: threadRootId !== null && p.alsoSend === "1",
      replyToId: p.replyToId || null,
    })
  }
  const tooLong = tooLongWords(text)
  return (
    <KeyboardAvoidingView
      style={[s.flex, { backgroundColor: c.bg }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("composer.send")}
              disabled={!canSend}
              onPress={send}
              style={({ pressed }) => [
                s.send,
                { backgroundColor: c.accent },
                (!canSend || pressed) && { opacity: 0.4 },
              ]}
            >
              <Icon name="send" size={16} color={c.accentInk} />
            </Pressable>
          ),
        }}
      />
      <MarkdownInput
        value={text}
        onChangeText={setText}
        placeholder={p.placeholder || t("composer.message")}
        formatting={formatting}
        style={s.input}
        autoFocus
      />
      {tooLong ? (
        <Text accessibilityRole="alert" style={[s.tooLong, { color: c.danger }]}>
          {tooLong}
        </Text>
      ) : null}
      <FormatBar full onFormat={formatting.apply} />
      <View style={{ height: bottom }} />
    </KeyboardAvoidingView>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  input: { flex: 1, fontSize: 16, lineHeight: 24, padding: 16, textAlignVertical: "top" },
  tooLong: { paddingHorizontal: 16, paddingBottom: 6, fontSize: 14 },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
})

// The live Markdown input: the text stays the Markdown source, styled as you type (`highlightMarkdown`,
// markers dimmed), with format buttons that run `applyFormat` on the selection.
import { applyFormat, type Format, highlightMarkdown, type Selection } from "@nawah/client"
import { type Ref, type RefObject, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, type TextInputInstance, type TextStyle, View } from "react-native"
import { Icon } from "../../components/ui.tsx"
import { useColors } from "../../theme.ts"
import { markRuns, runStyle } from "./marks.ts"

/**
 * The selection, and formatting it. After a format the input gets the selection `applyFormat` returns: set on
 * the input itself a frame later, since a `selection` prop loses the race with Android's echo of the new text.
 */
export const useFormatting = (text: string, setText: (v: string) => void) => {
  const [sel, setSel] = useState<Selection>({ start: text.length, end: text.length })
  const input = useRef<TextInputInstance | null>(null)
  const apply = (f: Format) => {
    const r = applyFormat(text, sel, f)
    setText(r.text)
    setSel(r.sel)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelection(r.sel.start, r.sel.end)
    })
  }
  const onSelectionChange = (e: { nativeEvent: { selection: Selection } }) => setSel(e.nativeEvent.selection)
  return { sel, setSel, apply, input, onSelectionChange }
}

export const MarkdownInput = (p: {
  value: string
  onChangeText: (v: string) => void
  placeholder: string
  formatting: ReturnType<typeof useFormatting>
  inputRef?: Ref<TextInputInstance>
  style?: TextStyle
  autoFocus?: boolean
}) => {
  const c = useColors()
  return (
    <TextInput
      ref={(el) => {
        p.formatting.input.current = el
        if (typeof p.inputRef === "function") p.inputRef(el)
        else if (p.inputRef) (p.inputRef as RefObject<TextInputInstance | null>).current = el
      }}
      onChangeText={p.onChangeText}
      onSelectionChange={p.formatting.onSelectionChange}
      placeholder={p.placeholder}
      accessibilityLabel={p.placeholder}
      placeholderTextColor={c.muted}
      multiline
      autoFocus={p.autoFocus}
      style={[{ color: c.ink }, p.style]}
      selectionColor={c.accentSoft}
      cursorColor={c.ink}
    >
      {/* Styled children instead of `value`: the text is the source, each run styled by its spans. */}
      {markRuns(p.value, highlightMarkdown(p.value)).map((r, i) => (
        <Text key={i} style={runStyle(r.kinds, c)}>
          {r.text}
        </Text>
      ))}
    </TextInput>
  )
}

const BUTTONS: ReadonlyArray<{ f: Format; label: string; glyph: string; style?: TextStyle }> = [
  { f: "bold", label: "Bold", glyph: "B", style: { fontWeight: "800" } },
  { f: "italic", label: "Italic", glyph: "I", style: { fontStyle: "italic", fontFamily: "serif" } },
  { f: "strike", label: "Strikethrough", glyph: "S", style: { textDecorationLine: "line-through" } },
  { f: "code", label: "Code", glyph: "</>", style: { fontFamily: "monospace", fontSize: 13 } },
  { f: "link", label: "Link", glyph: "" },
  { f: "bullet", label: "Bulleted list", glyph: "•" },
  { f: "numbered", label: "Numbered list", glyph: "1." },
  { f: "quote", label: "Quote", glyph: "❝" },
  { f: "codeblock", label: "Code block", glyph: "{ }", style: { fontFamily: "monospace", fontSize: 13 } },
]
const INLINE: ReadonlyArray<Format> = ["bold", "italic", "strike", "code", "link"]

/** Format buttons: the inline five (selection bar) or all nine (full editor toolbar). */
export const FormatBar = (p: { onFormat: (f: Format) => void; full?: boolean; floating?: boolean }) => {
  const c = useColors()
  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel="Format"
      style={[
        s.bar,
        p.floating
          ? [s.floating, { backgroundColor: c.bg, borderColor: c.ruleStrong }]
          : { borderColor: c.rule, backgroundColor: c.surface },
      ]}
    >
      {BUTTONS.filter((b) => p.full || INLINE.includes(b.f)).map((b) => (
        <Pressable
          key={b.f}
          accessibilityRole="button"
          accessibilityLabel={b.label}
          onPress={() => p.onFormat(b.f)}
          hitSlop={4}
          style={({ pressed }) => [s.button, pressed && { backgroundColor: c.hover }]}
        >
          {b.f === "link" ? (
            <Icon name="link" size={17} color={c.ink} />
          ) : (
            <Text style={[s.glyph, { color: c.ink }, b.style]}>{b.glyph}</Text>
          )}
        </Pressable>
      ))}
    </View>
  )
}

const s = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 4, paddingVertical: 2 },
  floating: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 12,
    marginTop: 6,
    elevation: 3,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  button: { minWidth: 40, height: 40, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  glyph: { fontSize: 16 },
})

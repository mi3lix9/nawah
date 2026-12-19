// A message body as RN Text and View, from `parseMarkdown`. Never HTML, never a WebView.
import type { Block, Inline } from "@nawah/client"
import { Fragment, type ReactNode } from "react"
import { Linking, ScrollView, StyleSheet, Text, View } from "react-native"

/** The colors a body draws with: one set in my accent bubble, another in everyone else's. */
export type Tone = {
  readonly ink: string
  readonly muted: string
  readonly link: string
  readonly codeBg: string
  readonly rule: string
  readonly mention: string
  readonly mentionBg: string
}

type Ctx = { readonly tone: Tone; readonly handles: ReadonlySet<string> }

const inline = (xs: ReadonlyArray<Inline>, x: Ctx): ReactNode =>
  xs.map((n, i) => <Fragment key={i}>{inlineOne(n, x)}</Fragment>)

const inlineOne = (n: Inline, x: Ctx): ReactNode => {
  switch (n.type) {
    case "text":
      return n.text
    case "br":
      return "\n"
    case "strong":
      return <Text style={s.strong}>{inline(n.children, x)}</Text>
    case "em":
      return <Text style={s.em}>{inline(n.children, x)}</Text>
    case "del":
      return <Text style={s.del}>{inline(n.children, x)}</Text>
    case "code":
      return <Text style={[s.mono, { backgroundColor: x.tone.codeBg }]}>{n.text}</Text>
    case "link":
      return (
        <Text
          accessibilityRole="link"
          onPress={() => void Linking.openURL(n.href)}
          style={{ color: x.tone.link, textDecorationLine: "underline" }}
        >
          {inline(n.children, x)}
        </Text>
      )
    case "mention":
      return x.handles.has(n.handle) ? (
        <Text style={{ color: x.tone.mention, backgroundColor: x.tone.mentionBg, fontWeight: "500" }}>
          @{n.text ?? n.handle}
        </Text>
      ) : (
        `@${n.text ?? n.handle}`
      )
  }
}

const HEADING = [22, 20, 18, 16, 15, 15] as const

const block = (b: Block, x: Ctx, key: number): ReactNode => {
  const t = x.tone
  switch (b.type) {
    case "paragraph":
      return (
        <Text key={key} style={[s.text, { color: t.ink }]}>
          {inline(b.children, x)}
        </Text>
      )
    case "heading": {
      const size = HEADING[b.level - 1] ?? 15
      return (
        <Text
          key={key}
          accessibilityRole="header"
          style={[s.text, s.strong, { color: t.ink, fontSize: size, lineHeight: size + 6 }]}
        >
          {inline(b.children, x)}
        </Text>
      )
    }
    case "code":
      return (
        <ScrollView key={key} horizontal style={[s.hscroll, s.codeBlock, { backgroundColor: t.codeBg }]}>
          <Text selectable style={[s.mono, s.codeText, { color: t.ink }]}>
            {b.text}
          </Text>
        </ScrollView>
      )
    case "quote":
      return (
        <View key={key} style={[s.quote, { borderColor: t.rule }]}>
          {blocks(b.children, x)}
        </View>
      )
    case "list":
      return (
        <View key={key} style={s.list}>
          {b.items.map((item, i) => (
            <View key={i} style={s.item}>
              <Text style={[s.text, s.marker, { color: t.muted }]}>
                {item.checked !== null ? (item.checked ? "☑" : "☐") : b.ordered ? `${b.start + i}.` : "•"}
              </Text>
              <View style={s.flex}>{blocks(item.children, x)}</View>
            </View>
          ))}
        </View>
      )
    case "table":
      return (
        <ScrollView key={key} horizontal style={s.hscroll}>
          <View style={[s.table, { borderColor: t.rule }]}>
            {[b.header, ...b.rows].map((row, r) => (
              <View key={r} style={[s.tr, r > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.rule }]}>
                {row.map((cell, i) => (
                  <Text key={i} style={[s.td, { color: t.ink, textAlign: b.align[i] ?? "auto" }, r === 0 && s.strong]}>
                    {inline(cell, x)}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      )
    case "hr":
      return <View key={key} style={[s.hr, { backgroundColor: t.rule }]} />
  }
}

const blocks = (bs: ReadonlyArray<Block>, x: Ctx) => bs.map((b, i) => block(b, x, i))

export const Markdown = (p: { blocks: ReadonlyArray<Block>; tone: Tone; handles: ReadonlySet<string> }) => (
  <View style={s.body}>{blocks(p.blocks, { tone: p.tone, handles: p.handles })}</View>
)

const s = StyleSheet.create({
  body: { gap: 6 },
  flex: { flexShrink: 1, minWidth: 0, gap: 4 },
  text: { fontSize: 15, lineHeight: 24 },
  strong: { fontWeight: "700" },
  em: { fontStyle: "italic" },
  del: { textDecorationLine: "line-through" },
  mono: { fontFamily: "monospace", fontSize: 13, writingDirection: "ltr" },
  hscroll: { flexGrow: 0 },
  codeBlock: { borderRadius: 8 },
  codeText: { paddingHorizontal: 10, paddingVertical: 8, lineHeight: 19 },
  quote: { borderStartWidth: 3, paddingStart: 10, gap: 6 },
  list: { gap: 2 },
  item: { flexDirection: "row", gap: 6 },
  marker: { minWidth: 16 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 6 },
  tr: { flexDirection: "row" },
  td: { minWidth: 72, maxWidth: 220, paddingHorizontal: 8, paddingVertical: 4, fontSize: 14 },
  hr: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
})

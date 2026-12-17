// A Bot's page (a "bot-html" message) in a locked-down WebView: the web's `features/bot/page.ts` on the phone.
import { HTML_HEIGHT, pageLeaveGuard, sandboxedHtml } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useMemo, useState } from "react"
import { Modal, Pressable, StyleSheet, Text, useColorScheme, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { WebView } from "react-native-webview"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"
import { pageMessage, pageNavigation } from "./page.ts"

/**
 * The page in an opaque about:blank origin with no app bridge, storage, cookies, cache, files or new windows; the
 * CSP in its HTML blocks network calls and `pageNavigation` keeps it on its own HTML. `originWhitelist` is "*" so
 * every URL reaches that guard: one outside the whitelist would be opened in the system browser instead.
 */
const PageView = ({ m, full }: { m: Message; full: boolean }) => {
  const scheme = useColorScheme() === "dark" ? "dark" : "light"
  const html = useMemo(() => sandboxedHtml(m.body, scheme, "webview"), [m.body, scheme])
  // Bumped when the page leaves anyway (Android lets a navigation through when the JS thread is slow to answer
  // `onShouldStartLoadWithRequest`): a new WebView shows it again from its source once, then it is emptied.
  const [load, setLoad] = useState(0)
  const [gone, setGone] = useState(false)
  const leave = useMemo(pageLeaveGuard, [html])
  const allow = useMemo(pageNavigation, [html, load])
  const [height, setHeight] = useState<number>(HTML_HEIGHT.initial)
  if (gone) return <View style={[s.web, full ? s.full : { height }]} />
  return (
    <WebView
      // A new WebView per theme too: swapping the source in place would unload our page and read as it leaving.
      key={`${scheme}:${load}`}
      source={{ html, baseUrl: "about:blank" }}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(r) => allow(r.url)}
      onMessage={(e) => {
        const msg = pageMessage(e.nativeEvent.data)
        if (msg?.type === "height") setHeight(msg.height)
        else if (msg?.type === "leave") {
          if (leave() === "restore") setLoad((n) => n + 1)
          else setGone(true)
        }
      }}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      incognito
      cacheEnabled={false}
      domStorageEnabled={false}
      geolocationEnabled={false}
      mediaCapturePermissionGrantType="deny"
      mixedContentMode="never"
      allowsLinkPreview={false}
      // An array: Android's native prop parser crashes on the string form.
      dataDetectorTypes={["none"]}
      webviewDebuggingEnabled={__DEV__}
      scrollEnabled={full}
      style={[s.web, full ? s.full : { height }]}
    />
  )
}

/** A "bot-html" message in the flow: the title and Open full screen over the page. */
export const PageCard = ({ m }: { m: Message }) => {
  const c = useColors()
  const [open, setOpen] = useState(false)
  const title = m.ref ?? ""
  const head = (icon: "expand" | "close", label: string, onPress: () => void) => (
    <View style={[s.head, { borderColor: c.rule }]}>
      <Icon name="file" size={14} color={c.muted} />
      <Text numberOfLines={1} style={[s.title, { color: c.ink }]}>
        {title}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={s.button}>
        <Icon name={icon} size={16} color={c.ink2} />
      </Pressable>
    </View>
  )
  return (
    <View
      accessibilityLabel={t("page.label", { title })}
      style={[s.card, { borderColor: c.rule, backgroundColor: c.bg }]}
    >
      {head("expand", t("page.fullScreen"), () => setOpen(true))}
      <PageView m={m} full={false} />
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={[s.full, { backgroundColor: c.bg }]}>
          {head("close", t("page.close"), () => setOpen(false))}
          {open ? <PageView m={m} full /> : null}
        </SafeAreaView>
      </Modal>
    </View>
  )
}

const s = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: "hidden", alignSelf: "stretch" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingStart: 12,
    paddingEnd: 4,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: "600" },
  button: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  web: { backgroundColor: "transparent" },
  full: { flex: 1 },
})

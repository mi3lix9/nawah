// Android: the Bot's page in One's native WebView (apps/mobile's page.tsx rules): its HTML only, a CSP that blocks
// network calls (no remote images), sized to the height the page reports. A page that leaves (navigates away) is
// shown again from its source once, then emptied for good.
import { HTML_HEIGHT, htmlMessage, pageLeaveGuard, sandboxedHtml } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { Android } from "one/android"
import { useMemo, useState } from "react"
import { useScheme } from "./scheme.ts"

export const PageFrame = ({ m, full }: { m: Message; full: boolean }) => {
  const scheme = useScheme()
  const html = useMemo(() => sandboxedHtml(m.body, scheme, "webview"), [m.body, scheme])
  const leave = useMemo(pageLeaveGuard, [html])
  const [load, setLoad] = useState(0)
  const [gone, setGone] = useState(false)
  const [height, setHeight] = useState<number>(HTML_HEIGHT.initial)
  const style = full ? { flex: 1, minHeight: 0 } : { height }
  if (gone) return <div style={style} />
  return (
    <Android.WebView
      key={`${scheme}:${load}`}
      source={{ html, baseUrl: "about:blank" }}
      style={{ width: "100%", ...style }}
      onMessage={(data) => {
        let parsed: unknown = null
        try {
          parsed = JSON.parse(data)
        } catch {}
        const msg = htmlMessage(parsed)
        if (msg?.type === "height") setHeight(msg.height)
        else if (msg?.type === "leave") {
          if (leave() === "restore") setLoad((n) => n + 1)
          else setGone(true)
        }
      }}
    />
  )
}

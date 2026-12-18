// iOS: the Bot's page in SwiftUI's WebView, same rules as PageFrame.tsx (Android).
import { HTML_HEIGHT, htmlMessage, pageLeaveGuard, sandboxedHtml } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { iOS } from "one/ios"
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
    <iOS.WebView
      key={`${scheme}:${load}`}
      html={html}
      style={{ width: "100%", ...style }}
      onMessage={(data: string) => {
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

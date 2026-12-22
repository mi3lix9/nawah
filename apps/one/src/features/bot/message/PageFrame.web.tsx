// A Bot's page in a sandboxed iframe (apps/web/src/features/bot/page.ts PageFrame + GuardPage): scripts only, in an
// opaque origin (no allow-same-origin), so it can't reach Nawah's cookies, storage, DOM or server; the CSP in its
// srcdoc blocks its network calls. Its remote images come in as data: URIs the app put in its source (usePage).
import { HTML_HEIGHT, HTML_SANDBOX, htmlMessage, pageLeaveGuard, sandboxedHtml } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useEffect, useMemo, useRef } from "react"
import { cn } from "../../../ui/index.ts"
import { useScheme } from "./scheme.ts"
import { usePage } from "./usePage.ts"

/** Unguessable by a page: part of each frame's leave token, so no other window can empty or reload a frame. */
const SALT = crypto.randomUUID()

/**
 * Guards the frame, from what its host script reports: a height only from this iframe's own window, a leave only
 * with this frame's token (it arrives after the page is gone, with no source). A page that leaves (it navigated, out
 * from under its CSP) is shown again from its source once, then emptied for good. `fit` sizes the frame to the page.
 */
type FrameProps = { m: Message; source: string; full: boolean; scheme: "light" | "dark" }
const Frame = ({ m, source, full, scheme }: FrameProps) => {
  const ref = useRef<HTMLIFrameElement>(null)
  const token = `${SALT}:${m.id}:${scheme}:${full ? "full" : "card"}`
  const srcDoc = useMemo(() => sandboxedHtml(source, scheme, "iframe", token), [source, scheme, token])
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const leave = pageLeaveGuard()
    const onMessage = (e: MessageEvent) => {
      const msg = htmlMessage(e.data)
      const own = e.source !== null && e.source === node.contentWindow
      if (msg?.type === "height" && own && !full) node.style.height = `${msg.height}px`
      else if (msg?.type === "leave" && msg.token === token && (own || e.source === null)) {
        if (leave() === "restore") node.srcdoc = srcDoc
        else {
          removeEventListener("message", onMessage)
          node.removeAttribute("srcdoc")
          node.src = "about:blank"
        }
      }
    }
    addEventListener("message", onMessage)
    return () => removeEventListener("message", onMessage)
  }, [srcDoc, token, full])
  return (
    <iframe
      ref={ref}
      sandbox={HTML_SANDBOX}
      srcDoc={srcDoc}
      referrerPolicy="no-referrer"
      loading="lazy"
      title={m.ref ?? ""}
      className={cn("block w-full border-0 bg-transparent", full && "min-h-0 flex-1")}
      style={full ? undefined : { height: HTML_HEIGHT.initial }}
    />
  )
}

// A theme change makes a new frame (and a new guard), so the guard never sees our own reload as the page leaving.
export const PageFrame = ({ m, full }: { m: Message; full: boolean }) => {
  const scheme = useScheme()
  const source = usePage(m)
  if (source === null)
    return (
      <div
        aria-busy="true"
        className={cn("w-full", full && "min-h-0 flex-1")}
        style={full ? undefined : { height: HTML_HEIGHT.initial }}
      />
    )
  return <Frame key={scheme} m={m} source={source} full={full} scheme={scheme} />
}

// Shows Nawah's notifications while the app is closed, and opens the chat when one is pressed. It caches nothing. Its
// address carries the app's language; the notice is `PushNotice` in packages/contracts/src/push.ts.
const query = new URL(self.location.href).searchParams
const arabic = query.get("lang") === "ar"
/** What the server writes in English. */
const WORDS = { "New message": "رسالة جديدة", "A Bot needs your approval": "بوت ينتظر موافقتك" }

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()))

self.addEventListener("push", (e) => {
  let notice
  try {
    notice = e.data.json()
  } catch {
    return
  }
  const show = async () => {
    // The app is in front of the person: it shows the message itself.
    const open = await self.clients.matchAll({ type: "window" })
    if (open.some((c) => c.focused)) return
    await self.registration.showNotification(notice.title, {
      body: (arabic && WORDS[notice.body]) || notice.body,
      tag: notice.tag,
      renotify: true,
      dir: "auto",
      icon: "/pwa-192x192.png",
      data: { conversationId: notice.conversationId, threadRootId: notice.threadRootId },
    })
  }
  e.waitUntil(show())
})

self.addEventListener("notificationclick", (e) => {
  e.notification.close()
  const { conversationId, threadRootId } = e.notification.data ?? {}
  const thread = threadRootId ? `?thread=${encodeURIComponent(threadRootId)}` : ""
  const path = conversationId ? `/c/${encodeURIComponent(conversationId)}${thread}` : "/"
  const go = async () => {
    const [app] = await self.clients.matchAll({ type: "window" })
    if (!app) return self.clients.openWindow(path)
    await app.focus()
    // The app moves itself (app/push.web.ts), so nothing half written is lost to a reload.
    app.postMessage({ nawahOpen: path })
  }
  e.waitUntil(go())
})

// Shows Nawah's notifications while no tab is open, and opens the chat of a pressed one. Nothing else: no cache, no fetch.
// The page registers it with its language (?lang=); what it gets is PushNotice of packages/contracts/src/push.ts.
const arabic = () => new URL(self.registration.active.scriptURL).searchParams.get("lang") === "ar"

self.addEventListener("push", (event) => {
  let notice
  try {
    notice = event.data.json()
  } catch {
    return
  }
  event.waitUntil(
    self.registration.showNotification(notice.hidden ? "Nawah" : notice.title, {
      body: notice.hidden ? (arabic() ? "رسالة جديدة" : "New message") : notice.body,
      tag: notice.tag,
      renotify: true,
      dir: "auto",
      icon: "/pwa-192x192.png",
      data: {
        href: notice.conversationId
          ? `/c/${encodeURIComponent(notice.conversationId)}${notice.threadRootId ? `?thread=${encodeURIComponent(notice.threadRootId)}` : ""}`
          : "/",
      },
    }),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const { href } = event.notification.data
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => {
      const tab = tabs[0]
      if (!tab) return self.clients.openWindow(href)
      tab.postMessage({ nawahOpen: href })
      return tab.focus()
    }),
  )
})

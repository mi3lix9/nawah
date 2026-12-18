// The pending bubble's one line for what is still on its way: "📷 3 photos", "📊 Lunch?" (the summary's emoji, local words).
import { t } from "../../../i18n/index.ts"
import type { Pending } from "../logic.ts"

export const pendingSummary = (p: Pending): string => {
  const files = p.files ?? []
  if (files.length > 0) {
    const first = files[0]!
    if (first.kind === "voice") return `🎤 ${t("content.voiceMessage")}`
    if (files.every((f) => f.mime.startsWith("image/"))) return `📷 ${t("content.photos", { count: files.length })}`
    if (files.every((f) => f.mime.startsWith("video/"))) return `🎬 ${t("content.videos", { count: files.length })}`
    if (files.every((f) => /^(image|video)\//.test(f.mime))) return `📷 ${t("content.media", { count: files.length })}`
    return files.length === 1 ? `📎 ${first.name}` : `📎 ${t("content.files", { count: files.length })}`
  }
  const c = p.content
  switch (c?._tag) {
    case "location":
      return `📍 ${c.location.title ?? t("attach.location")}`
    case "contact":
      return `👤 ${c.contact.name}`
    case "poll":
      return `📊 ${c.poll.question}`
    case "todo":
      return `☑️ ${c.todo.title}`
    default:
      return ""
  }
}

// The browser's own share sheet, where it has one.
export const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function"

export const share = (text: string) =>
  navigator.share(/^https?:/.test(text) ? { url: text } : { text }).catch(() => {})

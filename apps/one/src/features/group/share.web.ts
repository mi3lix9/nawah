import { One } from "one"

/** Phones and Safari have a share sheet; most browsers on a computer don't. */
export const canShare = () => typeof navigator.share === "function"
export const shareLink = (url: string) => navigator.share({ url })
/** Copies what is still being asked for. Safari copies only during the press, so it is handed the promise. */
export const copyReady = async (text: Promise<string>) => {
  try {
    const blob = text.then((x) => new Blob([x], { type: "text/plain" }))
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })])
    return true
  } catch {
    return One.Clipboard.setString(await text)
  }
}

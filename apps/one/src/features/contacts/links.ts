// A personal invite link in what somebody typed or pasted.
const LINK = /(?:^|\/)u\/([^/?#\s]{1,64})\/?(?:[?#]\S*)?$/

/** Its code: from "https://chat.example/u/k7m2" or "/u/k7m2"; null: it is a name or a handle. */
export const inviteIn = (text: string): string | null => {
  const found = LINK.exec(text.trim())
  if (!found) return null
  try {
    return decodeURIComponent(found[1]!)
  } catch {
    return null
  }
}

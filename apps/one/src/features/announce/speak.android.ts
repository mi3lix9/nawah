// One has no live region of its own on a phone: TalkBack is told directly.
import { activity } from "one/android-runtime"

export const speak = (words: string) => activity().getWindow().getDecorView().announceForAccessibility(words)

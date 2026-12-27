// "You: See you there" is two things with a direction each: who said it, in the app's language, and the words, in theirs.

/** The two parts of a preview (`homeRowPreview` marks the words with isolates); `by` is empty where nobody is named. */
export const splitAuthor = (text: string): { readonly by: string; readonly words: string } => {
  const m = /^([^\u2068]+)\u2068([^\u2068\u2069]*)\u2069$/.exec(text)
  return m ? { by: m[1]!, words: m[2]! } : { by: "", words: text }
}

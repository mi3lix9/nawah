import { directory, sameId, whoOf } from "@nawah/client"
import { namesOf, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"

/** "Zahraa is typing…" in a conversation (its id) or a Thread (its first message's); null when nobody is. */
export const useTypingWords = (where: string): string | null => {
  const { store } = useSessionState()
  const ids = Object.keys(store.typing[where] ?? {}).filter((id) => !sameId(id, store.me?.person.id))
  if (ids.length === 0) return null
  const dir = directory(store)
  return t("typing.words", {
    names: namesOf(ids.map((id) => whoOf(dir, id).name.split(" ")[0]!)),
    count: ids.length,
  })
}

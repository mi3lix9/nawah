import { directory, sameId, whoOf } from "@nawah/client"
import { useEffect } from "react"
import { useValue } from "one/values"
import { fadeOf, snappy, spring } from "../../../motion/index.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { WhoAvatar } from "../../shell/avatars.tsx"
import { useTypingWords } from "./typing.ts"

/** Who is writing, under the last message: their photos, and three dots in a bubble that grows out of its corner. */
export const TypingLine = ({ where }: { where: string }) => {
  const { store } = useSessionState()
  const words = useTypingWords(where)
  const grow = useValue(0)
  useEffect(() => void spring(grow, 1, snappy), [])
  const dir = directory(store)
  const ids = Object.keys(store.typing[where] ?? {}).filter((id) => !sameId(id, store.me?.person.id))
  if (words === null) return null
  return (
    <div
      data-typing=""
      className="mx-auto flex w-full max-w-column items-end gap-2 px-3 pt-2"
      motion={{ scale: grow, opacity: fadeOf(grow) }}
      style={{ transformOrigin: "24px 100%" }}
    >
      <div className="flex shrink-0">
        {ids.slice(0, 3).map((id, i) => (
          <span key={id} className={i > 0 ? "-ms-3" : undefined}>
            <WhoAvatar who={whoOf(dir, id)} size={32} />
          </span>
        ))}
      </div>
      <div className="talk-bubble flex h-10 items-center rounded-bubble bg-bubble px-3.25">
        <span aria-hidden="true" className="typing-dots flex items-center gap-1.25">
          <span />
          <span />
          <span />
        </span>
        {/* The bar over a chat says it already; a Thread's doesn't. */}
        <span {...(store.conversations[where] ? {} : { role: "status" })} className="sr-only">
          {words}
        </span>
      </div>
    </div>
  )
}

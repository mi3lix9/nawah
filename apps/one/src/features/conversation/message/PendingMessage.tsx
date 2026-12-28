// My message on its way: in its place at once, with a clock; what went wrong and what to do is under it (./Unsent.tsx).
import { bigStickerOf, messageText, parseMarkdown, timeLabel } from "@nawah/client"
import { useState } from "react"
import type { Pending } from "../../../app/ui.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { cn } from "../../../ui/index.ts"
import { threadKey } from "../composer/send.ts"
import { useLanding } from "../composer/useLanding.ts"
import { BIG_SIZE, StickerPicture } from "../../stickers/Sticker.tsx"
import { useMessageActions } from "./actions.ts"
import { bubbleClass } from "./bubble.ts"
import { BubbleWords, isLong } from "./BubbleWords.tsx"
import { findMessage } from "./find.ts"
import type { Mentioned } from "./Markdown.tsx"
import { Meta } from "./Meta.tsx"
import { Quote } from "./Quote.tsx"
import { UnsentBar, UnsentFiles } from "./Unsent.tsx"

/** Whom it mentions the server says. */
const NOBODY: Mentioned = new Map()

export const PendingMessage = ({
  p,
  summary,
  first = true,
  last = true,
}: {
  p: Pending
  /** It begins my run, and ends it: as its row will be once the server has it. */
  first?: boolean
  last?: boolean
  /** A poll, list, location or contact, in one line. */
  summary: string | null | undefined
}) => {
  const { store } = useSessionState()
  const [folded, setFolded] = useState(() => isLong(p.body))
  const [time] = useState(() => timeLabel(Date.now()))
  const act = useMessageActions()
  const arrival = useLanding(`pending-${p.clientId}`, p.threadRootId ? threadKey(p.threadRootId) : p.conversationId)
  const stickers = p.stickers ?? []
  const big = p.files?.length || summary ? null : bigStickerOf({ body: p.body, stickers, content: null, story: null })
  const q = p.replyToId ? findMessage(store, p.replyToId) : undefined
  const waiting = <Meta time={null} state="pending" />
  return (
    <div
      data-side="me"
      className={cn("mx-auto flex w-full max-w-column flex-col items-end px-3", first ? "pt-2" : "pt-0.75")}
    >
      <div
        data-bubble=""
        {...arrival.data}
        className={cn(
          big ? "flex flex-col items-end gap-1" : bubbleClass(true, first, last),
          "max-w-[min(88%,600px)]",
          arrival.still,
        )}
        ref={arrival.ref}
        motion={arrival.motion}
        style={{ transformOrigin: "100% 100%" }}
      >
        {q ? (
          <Quote
            mine
            q={{
              id: q.id,
              authorId: q.authorId,
              excerpt: q.deletedAt === null ? messageText(q) : "",
              deleted: q.deletedAt !== null,
            }}
            conversationId={p.conversationId}
            store={store}
            pane={p.threadRootId === null ? "main" : "thread"}
            act={act}
          />
        ) : null}
        <UnsentFiles p={p} />
        {summary ? <span className="font-medium">{summary}</span> : null}
        {big ? (
          <StickerPicture sticker={big} size={BIG_SIZE} loop />
        ) : p.body ? (
          <BubbleWords
            body={p.body}
            blocks={parseMarkdown(p.body, [], stickers)}
            stickers={stickers}
            mentioned={NOBODY}
            folded={folded}
            onUnfold={() => setFolded(false)}
            meta={p.failed ? null : waiting}
            room={<Meta time={time} state="sent" />}
          />
        ) : null}
        {p.failed || (p.body && !big) ? null : (
          <span className={cn("flex justify-end", big && "bubble-me rounded-pill px-2")}>{waiting}</span>
        )}
      </div>
      <UnsentBar p={p} />
    </div>
  )
}

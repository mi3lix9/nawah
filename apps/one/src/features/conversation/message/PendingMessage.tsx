// My message on its way: in its place at once, with a clock; what went wrong and what to do is under it (./Unsent.tsx).
import { bigStickerOf, messageText, splitStickers } from "@nawah/client"
import type { MessageSticker } from "@nawah/contracts"
import type { Pending } from "../../../app/ui.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { cn } from "../../../ui/index.ts"
import { threadKey } from "../composer/send.ts"
import { useLanding } from "../composer/useLanding.ts"
import { BIG_SIZE, INLINE_SIZE, StickerPicture } from "../../stickers/Sticker.tsx"
import { useMessageActions } from "./actions.ts"
import { bubbleClass } from "./bubble.ts"
import { findMessage } from "./find.ts"
import { Meta } from "./Meta.tsx"
import { Quote } from "./Quote.tsx"
import { UnsentBar, UnsentFiles } from "./Unsent.tsx"

const StickerText = ({ body, stickers }: { body: string; stickers: ReadonlyArray<MessageSticker> }) => (
  <>
    {splitStickers({ body, stickers }).map((x, i) =>
      typeof x === "string" ? (
        x
      ) : (
        <span key={i} className="inline-block align-middle">
          <StickerPicture sticker={x} size={INLINE_SIZE} />
        </span>
      ),
    )}
  </>
)

export const PendingMessage = ({
  p,
  summary,
}: {
  p: Pending
  /** A poll, list, location or contact, in one line. */
  summary: string | null | undefined
}) => {
  const { store } = useSessionState()
  const act = useMessageActions()
  const arrival = useLanding(`pending-${p.clientId}`, p.threadRootId ? threadKey(p.threadRootId) : p.conversationId)
  const stickers = p.stickers ?? []
  const big = p.files?.length || summary ? null : bigStickerOf({ body: p.body, stickers, content: null, story: null })
  const q = p.replyToId ? findMessage(store, p.replyToId) : undefined
  return (
    <div data-side="me" className="mx-auto flex w-full max-w-column flex-col items-end px-3 pt-2">
      <div
        data-bubble=""
        className={cn(
          big ? "flex flex-col items-end gap-1" : bubbleClass(true, true, true),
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
          <span dir="auto" className="whitespace-pre-wrap">
            <StickerText body={p.body} stickers={stickers} />
          </span>
        ) : null}
        {p.failed ? null : (
          <span className={cn("flex justify-end", big && "bubble-me rounded-pill px-2")}>
            <Meta time={null} state="pending" />
          </span>
        )}
      </div>
      <UnsentBar p={p} />
    </div>
  )
}

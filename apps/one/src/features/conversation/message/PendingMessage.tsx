// My message on its way: in its place at once, with a clock, or with what went wrong and a way to send it again.
import { bigStickerOf, messageText, splitStickers } from "@nawah/client"
import type { MessageSticker } from "@nawah/contracts"
import type { Pending } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { cn, Icon, press } from "../../../ui/index.ts"
import type { Picked } from "../attach/picked.ts"
import { BIG_SIZE, INLINE_SIZE, StickerPicture } from "../../stickers/Sticker.tsx"
import { useMessageActions } from "./actions.ts"
import { bubbleClass } from "./bubble.ts"
import { findMessage } from "./find.ts"
import { Meta } from "./Meta.tsx"
import { Quote } from "./Quote.tsx"
import { useArrival } from "./useArrival.ts"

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

/** The picked files as small tiles (photos) or names, and how far they are. */
const Files = ({ files, progress, failed }: { files: ReadonlyArray<Picked>; progress: number; failed: boolean }) => (
  <div className="flex flex-col gap-1.5 py-1">
    <div className="flex max-w-65 flex-wrap gap-1">
      {files.map((f) =>
        f.kind === "image" ? (
          <img key={f.key} src={f.uri} alt="" className="h-16 w-16 rounded-tight object-cover" />
        ) : (
          <span key={f.key} className="flex max-w-full items-center gap-1.5 text-sub">
            <Icon
              name={f.kind === "video" ? "play" : f.kind === "voice" ? "mic" : f.kind === "audio" ? "music" : "file"}
              size={16}
            />
            <span dir="auto" className="truncate">
              {f.kind === "voice" ? t("voice.label") : f.name}
            </span>
          </span>
        ),
      )}
    </div>
    {failed ? null : (
      <div
        role="progressbar"
        aria-label={t("media.uploading", { percent: Math.round(progress * 100) })}
        aria-valuenow={Math.round(progress * 100)}
        className="relative h-1 w-full overflow-hidden rounded-pill"
      >
        <div className="absolute inset-0 bg-current opacity-20" />
        <div className="relative h-full bg-current" style={{ width: `${Math.max(4, progress * 100)}%` }} />
      </div>
    )}
  </div>
)

export const PendingMessage = ({
  p,
  summary,
  onRetry,
}: {
  p: Pending
  /** A poll, list, location or contact, in one line. */
  summary: string | null | undefined
  onRetry: () => void
}) => {
  const { store, connection } = useSessionState()
  // Without a connection it waits, and goes by itself when that is back (OfflineNote).
  const failed = p.failed && connection !== "offline"
  const act = useMessageActions()
  const arrival = useArrival(`pending-${p.clientId}`, null)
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
        {p.files && p.files.length > 0 ? <Files files={p.files} progress={p.progress ?? 0} failed={failed} /> : null}
        {summary ? <span className="font-medium">{summary}</span> : null}
        {big ? (
          <StickerPicture sticker={big} size={BIG_SIZE} loop />
        ) : p.body ? (
          <span dir="auto" className="whitespace-pre-wrap">
            <StickerText body={p.body} stickers={stickers} />
          </span>
        ) : null}
        {failed ? null : (
          <span className={cn("flex justify-end", big && "bubble-me rounded-pill px-2")}>
            <Meta time={null} state="pending" />
          </span>
        )}
      </div>
      {failed ? (
        <div role="alert" className="flex flex-col items-end">
          {p.error ? (
            <p className="talk-pill m-0 mt-1 rounded-control px-3 py-1 text-end text-meta text-ink">{p.error}</p>
          ) : null}
          <button
            type="button"
            className={cn(
              "talk-pill mt-1 inline-flex min-h-hit items-center gap-2 rounded-pill px-3 text-sub font-semibold text-danger",
              press,
            )}
            onClick={onRetry}
          >
            <Icon name="info" size={18} />
            {t("message.notSent")}
            <span className="underline underline-offset-3">{t("message.retry")}</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}

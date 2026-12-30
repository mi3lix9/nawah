// A message on its way: its photos and files with how far they are, and under it what went wrong or what it waits for,
// with a way to send it again, change it or take it back.
import type { Pending } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Button, cn, Icon, useToast } from "../../../ui/index.ts"
import { FileTile } from "../attach/FileTile.tsx"
import { isAlbumPick, mixesKinds, type Picked } from "../attach/picked.ts"
import { discardSend, editSend, retrySend } from "../composer/send.ts"
import { Mosaic, ratiosOf } from "./Album.tsx"
import { useContentWidth } from "./room.ts"
import { VideoThumb } from "./Video"

/** `progress` runs over all the files, one after another. */
const stateOf = (i: number, count: number, progress: number) => {
  const done = progress * count - i
  return done >= 1 ? 1 : Math.max(0, done)
}

export const UnsentFiles = ({ p }: { p: Pending }) => {
  const files = p.files ?? []
  const width = useContentWidth(340)
  const progress = p.progress ?? 0
  if (files.length === 0) return null
  if (files.every(isAlbumPick) && !mixesKinds(files))
    return (
      <Mosaic
        ratios={ratiosOf(files)}
        tile={(i, size) => (
          <Photo
            key={files[i]!.key}
            f={files[i]!}
            size={size}
            done={stateOf(i, files.length, progress)}
            failed={p.failed}
          />
        )}
      />
    )
  return (
    <div className="flex max-w-full flex-col gap-1" style={{ width }}>
      {files.map((f) => (
        <FileTile
          key={f.key}
          name={f.kind === "voice" ? t("voice.label") : f.name}
          size={f.size}
          {...(f.kind === "voice"
            ? {
                lead: (
                  <span className="flex h-hit w-hit shrink-0 items-center justify-center">
                    <Icon name="mic" size={22} />
                  </span>
                ),
              }
            : {})}
        />
      ))}
    </div>
  )
}

const Photo = ({
  f,
  size,
  done,
  failed,
}: {
  f: Picked
  size: { width: number; height: number }
  done: number
  failed: boolean
}) => (
  <span className="relative block overflow-hidden bg-surface-2" style={size}>
    {f.uri === "" ? null : f.kind === "video" ? (
      <VideoThumb url={f.uri} />
    ) : (
      <img src={f.uri} alt={f.name} className="h-full w-full object-cover" />
    )}
    {done < 1 ? (
      <span
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center bg-[color-mix(in_srgb,var(--stage)_45%,transparent)] font-semibold text-stage-ink tabular-nums"
      >
        {failed ? (
          <Icon name="info" size={22} />
        ) : done > 0 ? (
          `${Math.round(done * 100)}%`
        ) : (
          <Icon name="clock" size={22} />
        )}
      </span>
    ) : null}
  </span>
)

/** What it says, and its buttons. Nothing while words are on their way: the clock in the bubble says it. */
export const UnsentBar = ({ p }: { p: Pending }) => {
  const session = useSession()
  const toast = useToast()
  const files = p.files ?? []
  if (!p.failed && !p.waiting && files.length === 0) return null
  const discard = () => {
    const { back, gone } = discardSend(p.clientId)
    toast.undo(t("unsent.discarded"), { undo: back, commit: gone })
  }
  const percent = String(Math.round((p.progress ?? 0) * 100))
  const small = "px-4"
  const words = p.failed
    ? p.error
      ? `${t("unsent.no")}. ${p.error}`
      : t("unsent.no")
    : p.waiting
      ? t("unsent.waiting")
      : files.every(isAlbumPick)
        ? t("unsent.sendingPhotos", { count: files.length, percent })
        : t("unsent.sendingFiles", { count: files.length, percent })
  return (
    <div
      role={p.failed ? "alert" : "status"}
      data-unsent={p.failed ? "failed" : p.waiting ? "waiting" : "sending"}
      className="mt-1 flex max-w-full flex-wrap items-center justify-end gap-2 rounded-card bg-bg py-1 ps-3.5 pe-1 text-sub"
    >
      <span className="flex min-w-40 flex-1 items-center gap-2 wrap-anywhere">
        {p.failed ? (
          <Icon name="info" size={20} className="text-danger" />
        ) : p.waiting ? (
          <Icon name="clock" size={18} className="text-muted" />
        ) : null}
        <span className="tabular-nums">{words}</span>
      </span>
      <span className="flex flex-wrap justify-end gap-2">
        {/* Not for one the server may have: changed, it would be there twice. */}
        {(p.failed || p.waiting) &&
        !p.tried &&
        !p.content &&
        p.body !== "" &&
        (files.length === 0 || p.againstRules) ? (
          <Button
            {...(p.againstRules ? { variant: "main" as const } : {})}
            className={small}
            onClick={() => editSend(p.clientId)}
          >
            {t("unsent.edit")}
          </Button>
        ) : null}
        <Button className={small} onClick={discard}>
          {t(p.failed || p.waiting ? "unsent.discard" : "unsent.cancel")}
        </Button>
        {p.failed && !p.againstRules ? (
          <Button variant="main" className={cn(small)} onClick={() => void retrySend(session, p.clientId)}>
            {t("unsent.retry")}
          </Button>
        ) : null}
      </span>
    </div>
  )
}

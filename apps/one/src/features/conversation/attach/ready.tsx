// What is about to be sent: the photos or files picked, dropped or pasted, some words to go with them, and what was left
// out and why.
import { formatBytes, overLimit } from "@nawah/client"
import { MAX_ALBUM, MAX_BODY } from "@nawah/contracts"
import { useState } from "react"
import { formatNumber } from "@nawah/ui/i18n"
import { useLayout } from "../../../app/layout.ts"
import { iso, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, cn, Icon, IconButton, KeepLive, press, Row } from "../../../ui/index.ts"
import { inputBox } from "../../../ui/Field.tsx"
import { Note } from "../composer/Over.tsx"
import { VideoThumb } from "../message/Video"
import type { Batch } from "./batch.ts"
import { FileTile } from "./FileTile.tsx"
import { isAlbumPick, mixesKinds, type Picked } from "./picked.ts"
import type { StepParts } from "./step.ts"

const Look = ({ f, whole = false }: { f: Picked; whole?: boolean }) =>
  f.kind === "video" ? (
    <span className="relative flex h-full w-full items-center justify-center bg-stage text-stage-ink">
      <VideoThumb url={f.uri} />
      <Icon name="play" size={26} className="absolute" />
    </span>
  ) : (
    <img src={f.uri} alt={f.name} className={cn("h-full w-full", whole ? "object-contain" : "object-cover")} />
  )

const titleOf = (files: ReadonlyArray<Picked>, asFiles: boolean) => {
  const count = files.length
  if (asFiles) return t("add.sendFiles", { count })
  const videos = files.filter((f) => f.kind === "video").length
  return t(videos === 0 ? "add.sendPhotos" : videos === count ? "add.sendVideos" : "add.sendItems", { count })
}

export const useReady = (o: {
  readonly batch: Batch
  readonly onRemove: (key: string) => void
  readonly onMore: () => void
  /** What stands under them to start with. */
  readonly words: string
  readonly onSend: (caption: string) => void
}): StepParts => {
  const { files, rest, tooBig } = o.batch
  const { store } = useSessionState()
  const { size } = useLayout()
  const [caption, setCaption] = useState(o.words)
  const [shown, setShown] = useState<string | null>(null)
  // Photos sent with a PDF go as files too: an album holds one kind.
  const asFiles = mixesKinds(files) || !files.every(isAlbumPick)
  const big = files.find((f) => f.key === shown) ?? files[0]
  const send = () => {
    if (files.length === 0 || overLimit(caption)) return
    o.onSend(caption)
    setCaption("")
  }
  return {
    title: files.length === 0 ? t("add.photos") : titleOf(files, asFiles),
    body: (
      <>
        <div className="flex flex-col px-2">
          {rest.length > 0 ? (
            <Note
              icon="info"
              tone="warn"
              title={t("add.many", { count: formatNumber(files.length + rest.length), max: formatNumber(MAX_ALBUM) })}
              text={t("add.manyText", { count: rest.length })}
            />
          ) : null}
          {tooBig.length > 0 ? (
            <Note
              icon="info"
              tone="bad"
              title={t("add.leftOut", { count: tooBig.length })}
              text={
                <>
                  {tooBig.map((f) => (
                    <bdi key={f.key} className="block">
                      {f.name} · {iso(formatBytes(f.size))}
                    </bdi>
                  ))}
                  {t("add.mostSize", { size: iso(formatBytes(store.server.rules.maxFileMb * 1024 * 1024)) })}
                </>
              }
            />
          ) : null}
        </div>
        {asFiles ? (
          <ul className="m-0 flex list-none flex-col gap-1 px-4 py-1">
            {files.map((f) => (
              <li key={f.key}>
                <FileTile name={f.name} size={f.size}>
                  <IconButton
                    label={t("add.removeN", { name: f.name })}
                    icon="close"
                    size={20}
                    onClick={() => o.onRemove(f.key)}
                  />
                </FileTile>
              </li>
            ))}
          </ul>
        ) : big ? (
          <>
            {/* A landscape phone has room for the row of them or for this. */}
            {size === "short" ? null : (
              <div className="mx-2 h-75 max-h-[32vh] shrink-0 overflow-hidden rounded-card bg-stage">
                <Look key={big.key} f={big} whole />
              </div>
            )}
            <ul className="m-0 flex shrink-0 list-none gap-2 overflow-x-auto p-2 [scrollbar-width:none]">
              <KeepLive />
              {files.map((f, i) => (
                <li key={f.key} className="relative h-21 w-21 shrink-0 overflow-hidden rounded-control bg-field">
                  <button
                    type="button"
                    aria-label={t(f.kind === "video" ? "add.videoN" : "add.photoN", { n: i + 1 })}
                    aria-pressed={f === big}
                    className={cn(
                      "h-full w-full focus-visible:-outline-offset-2",
                      f === big && "ring-2 ring-accent ring-inset",
                    )}
                    onClick={() => setShown(f.key)}
                  >
                    <Look f={f} />
                  </button>
                  <button
                    type="button"
                    aria-label={t("add.removeN", { name: f.name })}
                    className="absolute end-0 top-0 flex h-hit w-hit items-start justify-end p-1.5 text-stage-ink"
                    onClick={() => o.onRemove(f.key)}
                  >
                    <span className="flex h-6.5 w-6.5 items-center justify-center rounded-pill bg-[color-mix(in_srgb,var(--stage)_60%,transparent)]">
                      <Icon name="close" size={16} />
                    </span>
                  </button>
                </li>
              ))}
              <li className="shrink-0">
                <button
                  type="button"
                  className={cn(
                    "flex h-21 w-21 flex-col items-center justify-center gap-1 rounded-control border-2 border-dashed border-rule-strong text-label font-semibold text-accent-text",
                    press,
                  )}
                  onClick={o.onMore}
                >
                  <Icon name="plus" size={20} />
                  {t("add.more")}
                </button>
              </li>
            </ul>
          </>
        ) : null}
        {files.length > 0 ? (
          <div className="px-4 py-1.5">
            <input
              aria-label={t("add.words")}
              placeholder={t("add.wordsHint")}
              maxLength={MAX_BODY}
              value={caption}
              dir={caption === "" ? undefined : "auto"}
              className={cn(inputBox, "h-12 border-control")}
              onChange={(e) => setCaption(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return
                e.preventDefault()
                send()
              }}
            />
          </div>
        ) : null}
        {asFiles || files.length === 0 ? (
          <div className="px-1 pb-1">
            <Row icon="plus" tone="accent" label={t("add.more")} onClick={o.onMore} />
          </div>
        ) : null}
      </>
    ),
    foot: (
      <Button variant="main" wide disabled={files.length === 0 || overLimit(caption)} onClick={send}>
        <Icon name="send" size={20} />
        {t("composer.send")}
      </Button>
    ),
  }
}

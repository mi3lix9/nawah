// The phone's newest photos and videos: tap up to ten, in the order they go. Before that, one question.
import { formatDuration } from "@nawah/client"
import { MAX_ALBUM } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { useEffect, useState } from "react"
import { t } from "../../../i18n.ts"
import { haptic } from "../../../motion/index.ts"
import { Button, cn, Icon, useToast } from "../../../ui/index.ts"
import { Ask } from "./PermissionSheet.tsx"
import { askForLibrary, exportRecent, libraryAccess, type Recent, recentMedia } from "./pick.ts"
import type { Picked } from "./picked.ts"
import type { StepParts } from "./step.ts"

export const VideoLength = ({ ms }: { ms: number }) => (
  <span className="absolute start-1.5 bottom-1.5 rounded-pill bg-[color-mix(in_srgb,var(--stage)_60%,transparent)] px-1.5 py-0.5 text-tiny font-semibold text-stage-ink tabular-nums">
    {formatDuration(ms)}
  </span>
)

/** The newest photos where they may be read; null elsewhere. */
export const useRecent = (open: boolean) => {
  const [recent, setRecent] = useState<ReadonlyArray<Recent> | null>(null)
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!open) return
    let live = true
    void recentMedia().then((r) => live && setRecent(r))
    return () => {
      live = false
    }
  }, [open, asked])
  return { recent, again: () => setAsked((n) => n + 1) }
}

export const usePhotos = (o: {
  readonly recent: ReadonlyArray<Recent> | null
  readonly again: () => void
  readonly onPicked: (files: ReadonlyArray<Picked>) => void
  /** The system's own picker, which needs no permission. */
  readonly onBrowse: () => void
  readonly onOff: () => void
}): StepParts => {
  const toast = useToast()
  const [chosen, setChosen] = useState<ReadonlyArray<string>>([])
  const [busy, setBusy] = useState(false)
  const title = t("add.photos")
  if (o.recent === null)
    return {
      title,
      body: <Ask icon="image" title={t("add.allowTitle")} text={t("add.allowText")} />,
      foot: (
        <>
          <Button
            variant="main"
            wide
            onClick={() =>
              libraryAccess() === "no" ? o.onOff() : void askForLibrary().then((ok) => (ok ? o.again() : o.onOff()))
            }
          >
            {t("add.allow")}
          </Button>
          <Button wide onClick={o.onBrowse}>
            {t("add.without")}
          </Button>
        </>
      ),
    }
  const toggle = (key: string) => {
    if (chosen.includes(key)) return setChosen(chosen.filter((k) => k !== key))
    if (chosen.length >= MAX_ALBUM) return toast(t("add.most", { max: formatNumber(MAX_ALBUM) }))
    haptic("select")
    setChosen([...chosen, key])
  }
  const next = () => {
    setBusy(true)
    Promise.all(chosen.flatMap((k) => o.recent!.find((r) => r.key === k) ?? []).map(exportRecent))
      .then(o.onPicked, (e: Error) => toast(e.message || t("common.error")))
      .finally(() => setBusy(false))
  }
  return {
    title,
    body: (
      <div className="mx-2 grid grid-cols-3 gap-0.75 overflow-hidden rounded-control md:grid-cols-4">
        {o.recent.map((r, i) => {
          const at = chosen.indexOf(r.key)
          return (
            <button
              key={r.key}
              type="button"
              role="checkbox"
              aria-checked={at >= 0}
              aria-label={t(r.video ? "add.videoN" : "add.photoN", { n: i + 1 })}
              className="relative aspect-square overflow-hidden bg-field focus-visible:-outline-offset-2"
              onClick={() => toggle(r.key)}
            >
              <img src={r.uri} alt="" className="h-full w-full object-cover" />
              <span
                className={cn(
                  "absolute end-1.5 top-1.5 flex h-6.5 min-w-6.5 items-center justify-center rounded-pill border-2 border-stage-ink px-1 text-meta font-bold text-accent-ink",
                  at >= 0 ? "bg-accent" : "bg-[color-mix(in_srgb,var(--stage)_25%,transparent)]",
                )}
              >
                {at >= 0 ? formatNumber(at + 1) : null}
              </span>
              {r.video ? <VideoLength ms={r.durationMs} /> : null}
            </button>
          )
        })}
        <button
          type="button"
          className="flex aspect-square flex-col items-center justify-center gap-1 bg-field p-1 text-center text-label font-semibold text-accent-text focus-visible:-outline-offset-2"
          onClick={o.onBrowse}
        >
          <Icon name="image" size={24} />
          {t("add.browse")}
        </button>
      </div>
    ),
    foot:
      chosen.length === 0 ? (
        <p className="m-0 flex min-h-hit items-center justify-center text-center text-sub text-muted">
          {t("add.tapPhotos")}
        </p>
      ) : (
        <div className="flex items-center gap-3">
          <span role="status" className="shrink-0 ps-1 text-sub">
            {t("add.chosen", { count: formatNumber(chosen.length), max: formatNumber(MAX_ALBUM) })}
          </span>
          <Button variant="main" className="min-h-12.5 flex-1" busy={busy} onClick={next}>
            {t("add.next")}
          </Button>
        </div>
      ),
  }
}

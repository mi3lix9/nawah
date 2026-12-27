// The browser draws video: a still from the file for a tile, and a player with its own controls in the viewer.
import { formatDuration } from "@nawah/client"
import { useEffect, useRef, useState } from "react"
import { t } from "../../../i18n.ts"
import { cn, Icon, IconButton, press } from "../../../ui/index.ts"
import { nextSpeed, speedWords, usePlaying } from "./playing.ts"

export const VideoThumb = ({ url }: { url: string | null }) =>
  url ? (
    <video src={`${url}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full bg-stage object-cover" />
  ) : (
    <div className="h-full w-full bg-stage" />
  )

/** The browser's own player: a story's. */
export const VideoPlayer = ({ url }: { url: string }) => (
  <video src={url} controls autoPlay playsInline className="max-h-full max-w-full" />
)

const control = "text-stage-ink hover:bg-stage-ctl"

/** A video and what plays it, by name: no control that shows only under a pointer. */
export const VideoStage = ({ url, name }: { url: string; name: string }) => {
  const video = useRef<HTMLVideoElement>(null)
  const [s, setS] = useState({ playing: false, at: 0, length: 0, muted: false, speed: 1 })
  usePlaying(s.playing, () => video.current?.pause())
  const read = () => {
    const v = video.current
    if (!v) return
    setS({
      playing: !v.paused,
      at: v.currentTime,
      length: Number.isFinite(v.duration) ? v.duration : 0,
      muted: v.muted,
      speed: v.playbackRate,
    })
  }
  const toggle = () => {
    const v = video.current
    if (v?.paused) void v.play().catch(() => {})
    else v?.pause()
  }
  const by = (seconds: number) => {
    const v = video.current
    if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + seconds))
  }
  useEffect(() => void video.current?.play().catch(() => {}), [url])
  return (
    <div className="flex h-full w-full min-w-0 flex-col">
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        <video
          ref={video}
          src={url}
          playsInline
          aria-label={name}
          className="max-h-full max-w-full"
          onClick={toggle}
          onPlay={read}
          onPause={read}
          onTimeUpdate={read}
          onLoadedMetadata={read}
          onVolumeChange={read}
          onRateChange={read}
        />
        {s.playing ? null : (
          <button
            type="button"
            aria-label={t("media.play")}
            className={cn(
              "absolute flex h-18 w-18 items-center justify-center rounded-pill bg-[color-mix(in_srgb,var(--stage)_55%,transparent)] text-stage-ink",
              press,
            )}
            onClick={toggle}
          >
            <Icon name="play" size={32} />
          </button>
        )}
      </div>
      <div className="mx-auto flex w-full max-w-column items-center gap-3 px-4 text-meta tabular-nums">
        <span>{formatDuration(s.at * 1000)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(0.1, s.length)}
          step={0.1}
          value={s.at}
          aria-label={t("see.at")}
          aria-valuetext={formatDuration(s.at * 1000)}
          className="h-hit min-w-0 flex-1 accent-[var(--stage-ink)]"
          onChange={(e) => {
            if (video.current) video.current.currentTime = Number(e.currentTarget.value)
          }}
        />
        <span>{formatDuration(s.length * 1000)}</span>
      </div>
      <div className="flex items-center justify-center gap-1">
        <button
          type="button"
          aria-label={t("see.back10")}
          className={cn("h-hit w-hit rounded-pill text-sub font-semibold", control, press)}
          onClick={() => by(-10)}
        >
          <bdi>−10</bdi>
        </button>
        <IconButton
          label={t(s.playing ? "media.pause" : "media.play")}
          icon={s.playing ? "pause" : "play"}
          className={control}
          onClick={toggle}
        />
        <IconButton
          label={t(s.muted ? "see.unmute" : "see.mute")}
          icon={s.muted ? "volumeOff" : "volume"}
          className={control}
          onClick={() => {
            if (video.current) video.current.muted = !s.muted
          }}
        />
        <button
          type="button"
          aria-label={t("see.speed", { speed: speedWords(s.speed) })}
          className={cn("h-hit min-w-hit rounded-pill text-sub font-semibold", control, press)}
          onClick={() => {
            if (video.current) video.current.playbackRate = nextSpeed(s.speed)
          }}
        >
          <bdi>{speedWords(s.speed)}</bdi>
        </button>
        <button
          type="button"
          aria-label={t("see.on10")}
          className={cn("h-hit w-hit rounded-pill text-sub font-semibold", control, press)}
          onClick={() => by(10)}
        >
          <bdi>+10</bdi>
        </button>
        {document.fullscreenEnabled ? (
          <IconButton
            label={t("see.fill")}
            icon="expand"
            className={control}
            onClick={() => void video.current?.requestFullscreen().catch(() => {})}
          />
        ) : null}
      </div>
    </div>
  )
}

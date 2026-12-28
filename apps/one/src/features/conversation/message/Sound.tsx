// A voice message and a song: a player is made at the first tap, so a chat full of them costs none until then.
import { formatBytes, formatDuration } from "@nawah/client"
import type { Media } from "@nawah/contracts"
import { useAudioPlayer, useAudioPlayerStatus } from "one/audio"
import { type ReactNode, use, useEffect, useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { cn, Icon, press, useToast } from "../../../ui/index.ts"
import { FileTile } from "../attach/FileTile.tsx"
import { useContentWidth } from "./room.ts"
import { Download } from "./Files.tsx"
import { filled, Mine } from "./mine.ts"
import { nextSpeed, speedWords, usePlaying } from "./playing.ts"
import { useMedia } from "./useMediaUrl.ts"

interface Played {
  readonly playing: boolean
  readonly at: number
  readonly length: number
}

const PlayButton = ({ playing, onClick }: { playing: boolean; onClick: () => void }) => (
  <button
    type="button"
    aria-label={t(playing ? "media.pause" : "media.play")}
    className={cn("flex h-hit w-hit shrink-0 items-center justify-center rounded-pill", filled(use(Mine)), press)}
    onClick={onClick}
  >
    <Icon name={playing ? "pause" : "play"} size={20} />
  </button>
)

const Playing = ({ url, speed, onStatus }: { url: string; speed: number; onStatus: (s: Played) => void }) => {
  const player = useAudioPlayer(url)
  const s = useAudioPlayerStatus(player)
  usePlaying(s.playing, () => player.pause())
  useEffect(() => player.play(), [player])
  useEffect(() => player.setPlaybackRate(speed, "high"), [player, speed])
  useEffect(
    () => onStatus({ playing: s.playing, at: s.currentTime * 1000, length: s.duration * 1000 }),
    [s.playing, s.currentTime, s.duration],
  )
  return (
    <PlayButton
      playing={s.playing}
      onClick={() => {
        if (s.playing) return player.pause()
        if (s.didJustFinish || (s.duration > 0 && s.currentTime >= s.duration - 0.05)) void player.seekTo(0)
        player.play()
      }}
    />
  )
}

const useSound = (m: Media) => {
  const { url, failed, insecure, retry } = useMedia(m.id)
  const toast = useToast()
  const [on, setOn] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [s, setS] = useState<Played>({ playing: false, at: 0, length: m.durationMs ?? 0 })
  const report = (n: Played) => {
    if (n.playing !== s.playing || Math.abs(n.at - s.at) > 200 || (n.length && n.length !== s.length)) setS(n)
  }
  const length = m.durationMs ?? s.length
  return {
    button:
      on && url ? (
        <Playing url={url} speed={speed} onStatus={report} />
      ) : (
        <PlayButton
          playing={false}
          onClick={() => {
            if (failed) {
              toast(t(insecure ? "see.insecure" : "see.didntLoad"))
              retry()
            } else setOn(true)
          }}
        />
      ),
    speed: { value: speed, next: () => setSpeed(nextSpeed(speed)) },
    started: s.playing || s.at > 0,
    at: s.at,
    length,
    done: length > 0 ? Math.min(1, s.at / length) : 0,
  }
}

const Bars = ({ bars, done }: { bars: ReadonlyArray<number>; done: number }) => (
  <span aria-hidden="true" className="flex h-7 items-center gap-0.5 overflow-hidden">
    {bars.map((b, i) => (
      <span
        key={i}
        className={cn("min-w-0.5 flex-1 rounded-pill bg-current", i / bars.length >= done && "opacity-32")}
        style={{ height: 4 + (b / 31) * 22 }}
      />
    ))}
  </span>
)

/** As many bars as there is room for, each the loudest of the ones it stands for. */
const thinned = (bars: ReadonlyArray<number>, most: number) => {
  if (bars.length <= most) return bars
  return Array.from({ length: most }, (_, i) =>
    Math.max(...bars.slice(Math.floor((i * bars.length) / most), Math.floor(((i + 1) * bars.length) / most))),
  )
}

export const Voice = ({ m }: { m: Media }) => {
  const s = useSound(m)
  const width = useContentWidth(270)
  const bars = thinned(m.waveform ?? Array.from({ length: 32 }, () => 4), 32)
  return (
    <div role="group" aria-label={t("voice.label")} className="flex items-center gap-2.5" style={{ width }}>
      {s.button}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Bars bars={bars} done={s.done} />
        <span className="text-meta tabular-nums">{formatDuration(s.started ? s.at : s.length)}</span>
      </span>
      <button
        type="button"
        aria-label={t("see.speed", { speed: speedWords(s.speed.value) })}
        className={cn("flex h-hit min-w-hit shrink-0 items-center justify-center rounded-pill", press)}
        onClick={s.speed.next}
      >
        <span className="relative overflow-hidden rounded-pill px-2 py-1 text-meta font-semibold tabular-nums">
          <span aria-hidden="true" className="absolute inset-0 bg-current opacity-12" />
          <bdi>{speedWords(s.speed.value)}</bdi>
        </span>
      </button>
    </div>
  )
}

export const Song = ({ m, end }: { m: Media; end?: ReactNode }) => {
  const s = useSound(m)
  const length = s.length ? formatDuration(s.length) : null
  return (
    <FileTile
      name={m.name}
      size={m.size}
      lead={s.button}
      sub={[s.started ? `${formatDuration(s.at)} / ${length ?? ""}` : length, iso(formatBytes(m.size))]
        .filter(Boolean)
        .join(" · ")}
    >
      {end ?? <Download m={m} />}
    </FileTile>
  )
}

// Making a sticker (from a message's photo, GIF or video, or a picked file), or changing one of mine: a square crop, up
// to 3 s of a video, the emoji it matches, its name, a sound, and how small it gets in text. An animated picture is
// never cropped, since that would stop it.
import {
  emojiFrom,
  formatDuration,
  packOf,
  pushRecent,
  RECENT_MAX,
  stickerLibrary,
  stickerNameFrom,
  stickerNameInput,
} from "@nawah/client"
import { MAX_STICKER_TAGS, type Sticker } from "@nawah/contracts"
import { One } from "one"
import { Gestures, useGesture } from "one/gestures"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { openSheet, type Sheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, IconButton, Input, Popover, Switch, useToast } from "../../ui/index.ts"
import { pickFiles, startRecording, stopRecording } from "../conversation/attach/pick.ts"
import { voiceRecorder } from "../conversation/attach/recorder.ts"
import { EmojiPicker } from "../conversation/composer/EmojiPicker.tsx"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { RangeInput } from "../settings/theme/RangeInput"
import { useStickerActions } from "./actions.ts"
import { ClipPreview } from "./ClipPreview"
import { canEditVideo, inspect, prepare, prepareSound } from "./convert"
import { clipMs, type Crop, type Inspected, type Sound } from "./convertShared.ts"
import { PackPicker } from "./PackPicker.tsx"
import { MAX_CLIP_MS, type StickerSource } from "./source.ts"
import { INLINE_SIZE, StickerPicture } from "./Sticker.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>
const STAGE = 224
const mic = voiceRecorder({ start: startRecording, stop: stopRecording })

/** Where the editor goes when it is done or left: the pack it was opened from, else nowhere. */
const leave = (s: Of<"StickerEditor">) =>
  openSheet(s.packId ? { _tag: "EditStickerPack", packId: s.packId, groupId: s.groupId } : null)

export const StickerEditorSheet = ({ s }: { s: Of<"StickerEditor"> }) => {
  const [at, setAt] = useState(0)
  const next = () => (at + 1 < s.sources.length ? setAt(at + 1) : leave(s))
  const source = s.sources[at] ?? null
  return (
    <>
      {s.sources.length > 1 ? (
        <p className="px-5 pt-4 text-[13px] text-[var(--muted)] tabular-nums">
          {t("stickers.fileOf", { n: at + 1, total: s.sources.length })}
        </p>
      ) : null}
      <Editor key={source?.key ?? s.sticker?.id} s={s} source={source} next={next} />
    </>
  )
}

/** The source as a file the platform's tools read, looked at; null while loading, or the words of what went wrong. */
const useInspected = (source: StickerSource | null): Inspected | { readonly problem: string } | null => {
  const session = useSession()
  const [got, setGot] = useState<Inspected | { readonly problem: string } | null>(null)
  useEffect(() => {
    if (!source) return
    let live = true
    const from = source.from
    ;(from._tag === "file" ? Promise.resolve(from.uri) : session.mediaUrl(from.id))
      .then((uri) => inspect(uri, source.type))
      .then(
        (f) => live && setGot(f),
        (e: Error) => live && setGot({ problem: e.message }),
      )
    return () => {
      live = false
    }
  }, [session, source])
  return got
}

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <section aria-label={label} className="flex flex-col gap-1.5">
    <h4 className="text-[13px] font-medium text-[var(--muted)]">{label}</h4>
    {children}
    {hint ? <p className="text-xs text-[var(--muted)]">{hint}</p> : null}
  </section>
)

/** Drags the picture under a square window; the slider zooms. */
const CropStage = ({
  f,
  zoom,
  center,
  setCenter,
  start,
}: {
  f: Inspected
  zoom: number
  center: { readonly x: number; readonly y: number }
  setCenter: (c: { x: number; y: number }) => void
  start: number
}) => {
  const from = useRef(center)
  const size = Math.min(f.width, f.height) / zoom
  const k = STAGE / size
  const drag = useGesture(
    Gestures.pan({
      onStart: () => {
        from.current = center
      },
      onChange: (e) => setCenter({ x: from.current.x - e.translation.x / k, y: from.current.y - e.translation.y / k }),
    }),
  )
  const box = {
    width: f.width * k,
    height: f.height * k,
    left: STAGE / 2 - center.x * k,
    top: STAGE / 2 - center.y * k,
  }
  return (
    <div
      ref={drag}
      role="img"
      aria-label={t("stickers.crop")}
      className="sticker-checks relative cursor-grab overflow-hidden rounded-2xl active:cursor-grabbing"
      // Physical left/top inside: the picture doesn't mirror in Arabic.
      style={{ width: STAGE, height: STAGE, touchAction: "none", direction: "ltr" }}
    >
      {f.kind === "video" ? (
        <ClipPreview uri={f.uri} start={start} ms={clipMs({ ...f, ms: f.ms - start })} style={box} />
      ) : (
        <img
          src={f.uri}
          alt=""
          className="pointer-events-none absolute max-w-none"
          style={{ position: "absolute", ...box }}
        />
      )}
    </div>
  )
}

const TagsField = ({ tags, set }: { tags: ReadonlyArray<string>; set: (tags: ReadonlyArray<string>) => void }) => {
  const [open, setOpen] = useState(false)
  const recent = useUi((u) => u.recentEmoji)
  return (
    <Field label={t("stickers.tags")} hint={t("stickers.tagsHint")}>
      <div className="flex flex-wrap items-center gap-2">
        {tags.map((tag) => (
          <button
            key={tag}
            type="button"
            aria-label={t("stickers.removeTag", { emoji: tag })}
            className="flex h-10 items-center gap-1.5 rounded-lg bg-[var(--surface-2)] ps-2.5 pe-2 text-xl hover:bg-[var(--hover)]"
            onClick={() => set(tags.filter((x) => x !== tag))}
          >
            {tag}
            <Icon name="close" size={13} className="text-[var(--muted)]" />
          </button>
        ))}
        {tags.length < MAX_STICKER_TAGS ? (
          <Popover
            label={t("chooseEmoji")}
            open={open}
            onOpenChange={setOpen}
            align="start"
            className="h-80 w-[min(100vw-24px,340px)] overflow-hidden p-0"
            trigger={
              <button
                type="button"
                aria-label={t("stickers.addTag")}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-dashed border-[var(--rule-strong)] text-[var(--muted)] hover:bg-[var(--hover)]"
              >
                <Icon name="plus" size={16} />
              </button>
            }
          >
            <div className="flex h-full flex-col">
              <EmojiPicker
                recent={recent}
                onPick={(emoji) => {
                  if (!tags.includes(emoji)) set([...tags, emoji])
                  setUi((u) => ({ recentEmoji: pushRecent(u.recentEmoji, emoji).slice(0, RECENT_MAX) }))
                  setOpen(false)
                }}
              />
            </div>
          </Popover>
        ) : null}
      </div>
    </Field>
  )
}

/** The sound: the one it has, a new one (recorded or a file), or none. */
type SoundState =
  | { readonly _tag: "none" }
  | { readonly _tag: "kept"; readonly ms: number }
  | ({ readonly _tag: "new"; readonly uri: string } & Sound)

const SoundField = ({
  sound,
  set,
  keptUrl,
}: {
  sound: SoundState
  set: (s: SoundState) => void
  keptUrl: string | null
}) => {
  const toast = useToast()
  const [since, setSince] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const on = useRef(false)
  const take = (uri: string, type: string) =>
    prepareSound(uri, type).then(
      (made) => set({ _tag: "new", uri, ...made }),
      (e: Error) => toast(e.message),
    )
  const stop = (keep: boolean) => {
    if (!on.current) return
    on.current = false
    setSince(null)
    void mic.end(keep).then((v) => v && take(v.uri, v.type))
  }
  const record = () => {
    on.current = true
    void mic.begin().then((ok) => {
      if (!on.current) return
      if (ok) {
        setNow(0)
        setSince(Date.now())
      } else {
        on.current = false
        toast(t("voice.denied"))
      }
    })
  }
  useEffect(() => {
    if (since === null) return
    const timer = setInterval(() => {
      setNow(Date.now() - since)
      // It stops itself just under the limit.
      if (Date.now() - since >= 4800) stop(true)
    }, 100)
    return () => clearInterval(timer)
  }, [since])
  // Left while recording: let go of the microphone.
  useEffect(() => () => stop(false), [])
  const url = sound._tag === "new" ? (sound.cut?.uri ?? sound.uri) : sound._tag === "kept" ? keptUrl : null
  return (
    <Field label={t("stickers.sound")} hint={t("stickers.soundHint")}>
      {sound._tag === "none" ? (
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => (since === null ? record() : stop(true))}>
            {since === null ? (
              <Icon name="mic" size={16} />
            ) : (
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--danger)]" />
            )}
            {since === null ? t("stickers.record") : `${t("stickers.stop")} · ${formatDuration(now)}`}
          </Button>
          <Button
            className="flex-1"
            disabled={since !== null}
            onClick={() =>
              void pickFiles("audio").then(
                (files) => files[0] && take(files[0].uri, files[0].type),
                (e: Error) => toast(e.message),
              )
            }
          >
            <Icon name="music" size={16} />
            {t("stickers.upload")}
          </Button>
        </div>
      ) : (
        <div className="flex h-11 items-center gap-2 rounded-lg border border-[var(--rule)] ps-1.5 pe-1.5">
          <IconButton
            label={t("media.play")}
            icon="play"
            size={16}
            disabled={!url}
            onClick={() => url && void One.Audio.play(url).catch(() => {})}
          />
          <span className="flex-1 text-sm tabular-nums">{formatDuration(Math.max(1000, sound.ms))}</span>
          <IconButton label={t("stickers.removeSound")} icon="trash" size={16} onClick={() => set({ _tag: "none" })} />
        </div>
      )}
      {sound._tag === "new" && sound.cut ? (
        <p role="status" className="text-xs text-[var(--ink-2)]">
          {t("stickers.soundCut")}
        </p>
      ) : null}
    </Field>
  )
}

const Editor = ({ s, source, next }: { s: Of<"StickerEditor">; source: StickerSource | null; next: () => void }) => {
  const act = useStickerActions()
  const toast = useToast()
  const { store } = useSessionState()
  const old: Sticker | null = s.sticker
  const got = useInspected(source)
  const problem = got && "problem" in got ? got.problem : null
  const f = got && !("problem" in got) ? got : null
  const [name, setName] = useState(old?.name ?? stickerNameFrom(source?.name ?? ""))
  const guess = source ? emojiFrom(source.name) : null
  const [tags, setTags] = useState<ReadonlyArray<string>>(old?.tags ?? [guess ?? "🙂"])
  const [sound, setSound] = useState<SoundState>(
    old?.soundMediaId ? { _tag: "kept", ms: old.soundMs ?? 0 } : { _tag: "none" },
  )
  const keptUrl = useMediaUrl(old?.soundMediaId ?? null)
  const [square, setSquare] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [centre, setCentre] = useState<{ x: number; y: number } | null>(null)
  const [start, setStart] = useState(0)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const pack = s.packId ? packOf(stickerLibrary(store), s.packId) : undefined

  const croppable = f !== null && (f.kind === "image" || (f.kind === "video" && canEditVideo))
  const side = f ? Math.min(f.width, f.height) / zoom : 0
  const within = (v: number, whole: number) => Math.min(whole - side / 2, Math.max(side / 2, v))
  const center = f
    ? { x: within(centre?.x ?? f.width / 2, f.width), y: within(centre?.y ?? f.height / 2, f.height) }
    : { x: 0, y: 0 }
  const crop: Crop | null =
    croppable && square
      ? {
          x: Math.floor(center.x - side / 2),
          y: Math.floor(center.y - side / 2),
          size: Math.max(1, Math.floor(side)),
        }
      : null
  const spare = f?.kind === "video" && canEditVideo ? Math.max(0, f.ms - MAX_CLIP_MS) : 0
  const taken = pack?.stickers.some((x) => x.name === name && x.id !== old?.id) ?? false
  const ready = name.length >= 2 && tags.length > 0 && (old !== null || f !== null) && !busy

  const save = (packIds: ReadonlyArray<string>) => {
    setBusy(true)
    const draft = { name, tags }
    const newSound = sound._tag === "new" ? sound : null
    const work = old
      ? Promise.resolve(newSound && act.uploadSound(newSound)).then((m) =>
          act.update(old.id, { ...draft, soundMediaId: m?.id ?? (sound._tag === "kept" ? old.soundMediaId : null) }),
        )
      : prepare(f!, crop, start).then((file) => act.make(file, draft, newSound, packIds))
    work
      .then(
        (made) => {
          if (!made) return
          // Back on the pack's page the new sticker is in view already.
          if (!s.packId) toast(t("stickers.made", { name }))
          next()
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }

  if (picking)
    return (
      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-center gap-2">
          <IconButton label={t("common.back")} icon="back" disabled={busy} onClick={() => setPicking(false)} />
          <h3 className="text-base font-semibold">{t("stickers.addTo")}</h3>
        </div>
        <PackPicker adding={null} busy={busy} onAdd={save} />
      </div>
    )

  /** The picture as it will be, at any size: the crop's window, scaled. */
  const small = (size: number) => {
    if (old)
      return (
        <span className="inline-block align-[-6px]">
          <StickerPicture sticker={old} size={size} />
        </span>
      )
    if (!f) return <span style={{ width: size, height: size }} />
    if (f.kind === "lottie")
      return (
        <span className="relative inline-block align-[-6px]" style={{ width: size, height: size }}>
          <ClipPreview uri={f.uri} lottie start={0} ms={0} style={{ width: size, height: size }} />
        </span>
      )
    const from = crop ?? { x: 0, y: 0, size: Math.max(f.width, f.height) }
    const k = size / from.size
    const box = {
      width: f.width * k,
      height: f.height * k,
      left: crop ? -from.x * k : (size - f.width * k) / 2,
      top: crop ? -from.y * k : (size - f.height * k) / 2,
    }
    return (
      <span
        className="relative inline-block overflow-hidden align-[-6px]"
        style={{ width: size, height: size, direction: "ltr" }}
      >
        {f.kind === "video" ? (
          <ClipPreview uri={f.uri} start={start} ms={clipMs({ ...f, ms: f.ms - start })} style={box} />
        ) : (
          <img src={f.uri} alt="" className="absolute max-w-none" style={{ position: "absolute", ...box }} />
        )}
      </span>
    )
  }

  return (
    <form
      data-sticker-editor=""
      className="flex flex-col gap-5 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready) return
        if (old || s.packId) save(s.packId ? [s.packId] : [])
        else setPicking(true)
      }}
    >
      <div className="flex flex-col items-center gap-3">
        {old ? (
          <StickerPicture sticker={old} size={STAGE} loop />
        ) : problem ? (
          <p role="alert" className="py-10 text-center text-sm text-[var(--danger)]">
            {problem}
          </p>
        ) : !f ? (
          <div
            role="status"
            aria-label={t("common.loading")}
            className="rounded-2xl bg-[var(--surface-2)]"
            style={{ width: STAGE, height: STAGE }}
          />
        ) : croppable && square ? (
          <CropStage f={f} zoom={zoom} center={center} setCenter={setCentre} start={start} />
        ) : f.kind === "lottie" ? (
          <ClipPreview uri={f.uri} lottie start={0} ms={0} style={{ width: STAGE, height: STAGE }} />
        ) : (
          <span className="sticker-checks overflow-hidden rounded-2xl">{small(STAGE)}</span>
        )}
        {croppable ? (
          <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[13px]">
            <span className="flex items-center gap-2">
              <Switch label={t("stickers.square")} checked={square} onCheckedChange={setSquare} />
              {t("stickers.square")}
            </span>
            {square ? (
              <span className="flex items-center gap-2">
                <Icon name="search" size={14} className="text-[var(--muted)]" />
                <RangeInput label={t("stickers.zoom")} value={(zoom - 1) * 50} onChange={(v) => setZoom(1 + v / 50)} />
              </span>
            ) : null}
          </div>
        ) : f?.kind === "animated" ? (
          <p className="text-center text-xs text-[var(--muted)]">{t("stickers.gifWhole")}</p>
        ) : f?.kind === "video" ? (
          <p className="text-center text-xs text-[var(--muted)]">{t("stickers.videoWhole")}</p>
        ) : null}
        {spare > 0 ? (
          <span className="flex w-full items-center justify-center gap-2 text-[13px]">
            {t("stickers.trim")}
            <RangeInput
              label={t("stickers.trim")}
              value={(start / spare) * 100}
              onChange={(v) => setStart(Math.round((v / 100) * spare))}
            />
            <span dir="ltr" className="text-[var(--muted)] tabular-nums">
              {(start / 1000).toFixed(1)}–{((start + MAX_CLIP_MS) / 1000).toFixed(1)} s
            </span>
          </span>
        ) : null}
      </div>

      <Field
        label={t("stickers.name")}
        {...(taken ? { hint: t("stickers.nameTaken") } : { hint: t("stickers.nameHint", { name: `:${name}:` }) })}
      >
        <Input
          aria-label={t("stickers.name")}
          dir="ltr"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="h-10"
          aria-invalid={name.length < 2}
          value={name}
          onChange={(e) => setName(stickerNameInput(e.currentTarget.value))}
        />
      </Field>
      <TagsField tags={tags} set={setTags} />
      <SoundField sound={sound} set={setSound} keptUrl={keptUrl} />
      <Field label={t("stickers.inTextTitle")}>
        <p
          data-in-text=""
          className={cn("self-start rounded-xl bg-[var(--surface-2)] px-3 py-1.5 text-[15px] leading-relaxed")}
        >
          {t("stickers.sampleBefore")} {small(INLINE_SIZE)} {t("stickers.sampleAfter")}
        </p>
      </Field>

      <div className="flex justify-end gap-2">
        {source && s.sources.length > 1 ? (
          <Button variant="ghost" className="me-auto" disabled={busy} onClick={next}>
            {t("stickers.skip")}
          </Button>
        ) : null}
        <Button variant="ghost" disabled={busy} onClick={() => leave(s)}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" disabled={!ready}>
          {busy ? t("stickers.working") : old || s.packId ? t("common.save") : t("stickers.choosePack")}
        </Button>
      </div>
    </form>
  )
}

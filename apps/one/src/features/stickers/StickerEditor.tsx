// Making a sticker (from a message's photo, GIF or video, or a picked file), or changing one of mine: a square crop, up
// to 3 s of a video, its name, the emoji it goes with, and a sound. An animated picture is never cropped, since that
// would stop it.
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
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Field, Icon, IconButton, press, Row, RowGroup, Sheet, useToast } from "../../ui/index.ts"
import { pickFiles, pickGallery } from "../conversation/attach/pick.ts"
import { mic } from "../conversation/attach/mic.ts"
import type { Picked } from "../conversation/attach/picked.ts"
import type { Take } from "../conversation/attach/recorder.ts"
import { EmojiPicker } from "../conversation/composer/EmojiPicker.tsx"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { RangeInput } from "../settings/theme/RangeInput"
import { useStickerActions } from "./actions.ts"
import { ClipPreview } from "./ClipPreview"
import { canEditVideo, inspect, prepare, prepareSound } from "./convert"
import { clipMs, type Crop, type Inspected, type Sound } from "./convertShared.ts"
import { usePackPicker } from "./PackPicker.tsx"
import { MAX_CLIP_MS, pickedSource, type StickerSource } from "./source.ts"
import { StickerPicture } from "./Sticker.tsx"
import { close, type Of } from "./StickerSheets.tsx"

const STAGE = 224

/** Where the editor goes when it is done: the pack it was opened from, else nowhere. */
const leave = (s: Of<"StickerEditor">) =>
  openSheet(s.packId ? { _tag: "EditStickerPack", packId: s.packId, groupId: s.groupId } : null)

export const StickerEditor = ({ s, open }: { s: Of<"StickerEditor">; open: boolean }) => {
  const [at, setAt] = useState(0)
  /** Another photo in the place of the one it opened with. */
  const [other, setOther] = useState<StickerSource | null>(null)
  const source = other ?? s.sources[at] ?? null
  return (
    <Editor
      key={source?.key ?? s.sticker?.id}
      s={s}
      open={open}
      source={source}
      at={at}
      onOther={setOther}
      next={() => {
        setOther(null)
        if (at + 1 < s.sources.length) setAt(at + 1)
        else leave(s)
      }}
    />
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

const Part = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div role="group" aria-label={label} className="flex flex-col gap-1.5 px-4">
    <span aria-hidden="true" className="px-1 text-sub font-semibold">
      {label}
    </span>
    {children}
    {hint ? <p className="m-0 px-1 text-meta text-muted">{hint}</p> : null}
  </div>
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
      className="sticker-checks relative cursor-grab overflow-hidden rounded-card active:cursor-grabbing"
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

const Tags = ({
  tags,
  set,
  onAdd,
}: {
  tags: ReadonlyArray<string>
  set: (tags: ReadonlyArray<string>) => void
  onAdd: () => void
}) => (
  <Part label={t("stick.goesWith")}>
    <div className="flex flex-wrap items-center gap-2">
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          aria-label={t("stickers.removeTag", { emoji: tag })}
          className={`flex h-hit items-center gap-2 rounded-pill bg-field px-4 text-title ${press}`}
          onClick={() => set(tags.filter((x) => x !== tag))}
        >
          {tag}
          <Icon name="close" size={16} className="text-muted" />
        </button>
      ))}
      {tags.length < MAX_STICKER_TAGS ? <IconButton label={t("stickers.addTag")} icon="plus" onClick={onAdd} /> : null}
    </div>
  </Part>
)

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
  const on = useRef<Take<Picked> | null>(null)
  const use = (uri: string, type: string) =>
    prepareSound(uri, type).then(
      (made) => set({ _tag: "new", uri, ...made }),
      (e: Error) => toast(e.message),
    )
  /** `kept`: a voice message took the microphone, and this is what it held. */
  const over = (kept: Promise<Picked | null>) => {
    on.current = null
    setSince(null)
    void kept.then((v) => v && use(v.uri, v.type))
  }
  const stop = (keep: boolean) => on.current && over(on.current.end(keep))
  const record = () => {
    const take = (on.current = mic.begin(over))
    void take.started.then((ok) => {
      if (on.current !== take) return
      if (ok) {
        setNow(0)
        setSince(Date.now())
      } else {
        on.current = null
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
  useEffect(() => () => void stop(false), [])
  const url = sound._tag === "new" ? (sound.cut?.uri ?? sound.uri) : sound._tag === "kept" ? keptUrl : null
  return (
    <Part label={t("stick.soundTitle")} hint={t("stick.soundText")}>
      {sound._tag === "none" ? (
        <div className="flex flex-wrap gap-2">
          <Button className="flex-1" onClick={() => (since === null ? record() : stop(true))}>
            {since === null ? (
              <Icon name="mic" size={20} />
            ) : (
              <span className="h-2.5 w-2.5 animate-pulse rounded-pill bg-danger-fill" />
            )}
            {since === null ? t("stickers.record") : `${t("stickers.stop")} · ${formatDuration(now)}`}
          </Button>
          <Button
            className="flex-1"
            disabled={since !== null}
            onClick={() =>
              void pickFiles("audio").then(
                (files) => files[0] && use(files[0].uri, files[0].type),
                (e: Error) => toast(e.message),
              )
            }
          >
            <Icon name="file" size={20} />
            {t("stick.file")}
          </Button>
        </div>
      ) : (
        <div className="flex min-h-13 items-center gap-2 rounded-control bg-field px-1">
          <IconButton
            label={t("media.play")}
            icon="play"
            disabled={!url}
            onClick={() => url && void One.Audio.play(url).catch(() => {})}
          />
          <span className="flex-1 tabular-nums">{formatDuration(Math.max(1000, sound.ms))}</span>
          <IconButton label={t("stickers.removeSound")} icon="trash" changes onClick={() => set({ _tag: "none" })} />
        </div>
      )}
      {sound._tag === "new" && sound.cut ? (
        <p role="status" className="m-0 px-1 text-meta text-ink-2">
          {t("stickers.soundCut")}
        </p>
      ) : null}
    </Part>
  )
}

const Editor = ({
  s,
  open,
  source,
  at,
  onOther,
  next,
}: {
  s: Of<"StickerEditor">
  open: boolean
  source: StickerSource | null
  at: number
  onOther: (source: StickerSource) => void
  next: () => void
}) => {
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
  const [step, setStep] = useState<"sticker" | "emoji" | "pack">("sticker")
  const recent = useUi((u) => u.recentEmoji)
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

  const picker = usePackPicker({ adding: null, busy, onAdd: save })
  if (step === "pack")
    return (
      <Sheet
        label={t("stick.which")}
        title={t("stick.which")}
        open={open}
        onCancel={close}
        onBack={() => setStep("sticker")}
        sizeKey="pack"
        foot={picker.foot}
      >
        {picker.body}
      </Sheet>
    )
  if (step === "emoji")
    return (
      <Sheet
        label={t("chooseEmoji")}
        title={t("chooseEmoji")}
        open={open}
        onCancel={close}
        onBack={() => setStep("sticker")}
        sizeKey="emoji"
      >
        <div className="flex flex-col" style={{ height: "min(430px, 60vh)" }}>
          <EmojiPicker
            recent={recent}
            onPick={(emoji) => {
              if (!tags.includes(emoji)) setTags([...tags, emoji])
              setUi((u) => ({ recentEmoji: pushRecent(u.recentEmoji, emoji).slice(0, RECENT_MAX) }))
              setStep("sticker")
            }}
          />
        </div>
      </Sheet>
    )
  /** The whole picture, inside the stage. */
  const whole = (f: Inspected) => {
    const size = STAGE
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

  const many = s.sources.length > 1
  const last = at + 1 >= s.sources.length
  const title = t(old ? "stick.edit" : many ? "stick.newMany" : "stick.new")
  const another = () =>
    void pickGallery(1).then(
      (files) => files[0] && onOther(pickedSource(files[0])),
      (e: Error) => toast(e.message || t("common.error")),
    )
  const go = () => {
    if (!ready) return
    if (old || s.packId) save(s.packId ? [s.packId] : [])
    else setStep("pack")
  }
  return (
    <Sheet
      label={title}
      title={title}
      open={open}
      onCancel={close}
      sizeKey={f || old || problem ? "sticker" : "loading"}
      {...(s.packId ? { onBack: () => leave(s) } : {})}
      foot={
        <div className="flex gap-2">
          {many ? (
            <Button className="min-h-12.5" disabled={busy} onClick={next}>
              {t("stick.skip")}
            </Button>
          ) : null}
          <Button variant="main" className="min-h-12.5 flex-1" busy={busy} disabled={!ready} onClick={go}>
            {busy
              ? t("stickers.working")
              : old || s.packId
                ? t(many && !last ? "stick.saveNext" : "stick.saveIt")
                : t("stick.next")}
          </Button>
        </div>
      }
    >
      <div data-sticker-editor="" className="flex flex-col gap-4 pb-3">
        {many ? (
          <p role="status" className="m-0 px-4 text-sub text-muted tabular-nums">
            {t("stickers.fileOf", { n: at + 1, total: s.sources.length })}
          </p>
        ) : null}
        <div className="flex justify-center">
          {old ? (
            <StickerPicture sticker={old} size={STAGE} loop />
          ) : problem ? (
            <p role="alert" className="m-0 px-6 py-10 text-center text-danger">
              {problem}
            </p>
          ) : !f ? (
            <div
              role="status"
              aria-label={t("common.loading")}
              className="rounded-card bg-field"
              style={{ width: STAGE, height: STAGE }}
            />
          ) : croppable && square ? (
            <CropStage f={f} zoom={zoom} center={center} setCenter={setCentre} start={start} />
          ) : f.kind === "lottie" ? (
            <ClipPreview uri={f.uri} lottie start={0} ms={0} style={{ width: STAGE, height: STAGE }} />
          ) : (
            <span className="sticker-checks overflow-hidden rounded-card">{whole(f)}</span>
          )}
        </div>
        {spare > 0 && f ? (
          <Part
            label={t("stick.which3")}
            hint={t("stick.startsAt", { at: formatDuration(start), length: formatDuration(f.ms) })}
          >
            <RangeInput
              label={t("stick.which3")}
              value={(start / spare) * 100}
              onChange={(v) => setStart(Math.round((v / 100) * spare))}
            />
          </Part>
        ) : null}
        {croppable && square ? (
          <div className="flex min-h-hit items-center gap-3 px-4">
            <Icon name="zoomIn" size={20} className="text-ink-2" />
            <RangeInput label={t("stickers.zoom")} value={(zoom - 1) * 50} onChange={(v) => setZoom(1 + v / 50)} />
          </div>
        ) : null}
        {old ? null : (
          <div className="px-2">
            <RowGroup className="bg-field">
              {croppable ? (
                <Row
                  label={t("stick.square")}
                  sub={t(square ? "stick.squareOn" : "stick.squareOff")}
                  on={square}
                  onToggle={setSquare}
                />
              ) : f?.kind === "animated" || f?.kind === "video" ? (
                <Row label={t(f.kind === "video" ? "stickers.videoWhole" : "stickers.gifWhole")} />
              ) : null}
              <Row icon="image" label={t("stick.another")} onClick={another} />
            </RowGroup>
          </div>
        )}
        <div className="px-4">
          <Field
            label={t("stickers.name")}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            hint={t("stickers.nameHint", { name: `\u2066:${name}:\u2069` })}
            error={taken ? t("stickers.nameTaken") : null}
            value={name}
            onChange={(v) => setName(stickerNameInput(v))}
          />
        </div>
        <Tags tags={tags} set={setTags} onAdd={() => setStep("emoji")} />
        <SoundField sound={sound} set={setSound} keptUrl={keptUrl} />
        {old ? (
          <div className="px-2">
            <RowGroup className="bg-field">
              <Row
                icon="trash"
                tone="danger"
                label={t("stick.remove")}
                onClick={() => void act.remove(old.id).then(() => leave(s))}
              />
            </RowGroup>
          </div>
        ) : null}
      </div>
    </Sheet>
  )
}

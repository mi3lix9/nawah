// Side effects of rich messages: measuring picked files, uploading and sending, votes and marks, the position.
import { type MediaId, NewContent } from "@nawah/contracts"
import {
  type ApiPayload,
  type ApiTag,
  describeFailure,
  kindOfType,
  NawahClient,
  Offline,
  waveformFromSamples,
} from "@nawah/client"
import { Cause, Effect, Queue, Schema, Stream } from "effect"
import { Command } from "effect/ui"
import { Message } from "../../app/messages.ts"
import { type Picked, Upload } from "../../app/model.ts"
import { t } from "../../i18n.ts"
import { fileOf, keepFile, releaseFiles } from "./files.ts"

const Id = Schema.String

const call = <T extends ApiTag>(tag: T, payload: ApiPayload<T>) =>
  Effect.gen(function* () {
    const client = yield* NawahClient
    return yield* client.call(tag, payload)
  }).pipe(
    Effect.catchDefect((defect) =>
      Effect.logError(`${tag} died`, Cause.die(defect)).pipe(
        Effect.andThen(Effect.fail(new Offline({ message: t("common.error") }))),
      ),
    ),
  )

/** Reads a picked file's size and length from an element that loads it; nulls when it can't (3 s at most). */
const measure = (file: File, url: string): Promise<Pick<Picked, "width" | "height" | "durationMs">> => {
  const none = { width: null, height: null, durationMs: null }
  const kind = kindOfType(file.type)
  if (kind === "file") return Promise.resolve(none)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(none), 3000)
    const finish = (v: Pick<Picked, "width" | "height" | "durationMs">) => (clearTimeout(timer), resolve(v))
    if (kind === "image") {
      const img = new Image()
      img.onload = () => finish({ width: img.naturalWidth, height: img.naturalHeight, durationMs: null })
      img.onerror = () => finish(none)
      img.src = url
      return
    }
    const el = document.createElement(kind === "video" ? "video" : "audio")
    el.preload = "metadata"
    el.onloadedmetadata = () => {
      const ms = Number.isFinite(el.duration) ? el.duration * 1000 : null
      finish(
        el instanceof HTMLVideoElement
          ? { width: el.videoWidth || null, height: el.videoHeight || null, durationMs: ms }
          : { width: null, height: null, durationMs: ms },
      )
    }
    el.onerror = () => finish(none)
    el.src = url
  })
}

/** Gives each picked file an object URL for its tile, and its size and length for the album and upload. */
export const ProbeFiles = Command.make(
  "ProbeFiles",
  { args: { files: Schema.Array(Schema.instanceOf(File)) } },
  ({ files }) =>
    Effect.promise(() =>
      Promise.all(
        files.map(async (file): Promise<Picked> => {
          const url = URL.createObjectURL(file)
          const key = keepFile(file)
          return {
            key,
            name: file.name,
            type: file.type,
            size: file.size,
            url,
            kind: kindOfType(file.type),
            ...(await measure(file, url)),
          }
        }),
      ),
    ).pipe(Effect.map((items) => Message.ProbedFiles({ items }))),
)

/** Frees picked files and their preview URLs once nothing shows or sends them. */
export const ReleaseFiles = Command.make(
  "ReleaseFiles",
  { args: { items: Schema.Array(Schema.Struct({ key: Schema.String, url: Schema.String })) } },
  ({ items }) => Effect.sync(() => (releaseFiles(items), Message.Ignored())),
)

/**
 * Uploads the files one by one, reporting progress, then sends the message: the uploads as one media message, else
 * `content`. Sent or FailedSend ends it.
 */
export const SendContent = Command.make(
  "SendContent",
  {
    args: {
      clientId: Id,
      conversationId: Id,
      body: Schema.String,
      threadRootId: Schema.NullOr(Id),
      alsoSentToRoom: Schema.Boolean,
      replyToId: Schema.NullOr(Id),
      content: Schema.NullOr(NewContent),
      uploads: Schema.Array(Upload),
    },
    stream: true,
  },
  (args) =>
    Stream.callback<Message>((queue) =>
      Effect.gen(function* () {
        const client = yield* NawahClient
        const ids: Array<MediaId> = []
        const n = args.uploads.length
        for (const [i, u] of args.uploads.entries()) {
          if (u.mediaId) {
            ids.push(u.mediaId as MediaId) // uploaded before a failed send: not again
            continue
          }
          const file = fileOf(u.key)
          if (!file) return yield* Effect.fail(new Offline({ message: t("attach.fileGone") }))
          const media = yield* client.upload(file, u.meta, (f) =>
            Queue.offerUnsafe(queue, Message.UploadProgressed({ clientId: args.clientId, fraction: (i + f) / n })),
          )
          ids.push(media.id)
          Queue.offerUnsafe(queue, Message.UploadedFile({ clientId: args.clientId, key: u.key, mediaId: media.id }))
        }
        const content: NewContent | null =
          n > 0 ? { _tag: "media", items: ids.map((mediaId) => ({ _tag: "upload" as const, mediaId })) } : args.content
        return yield* call("messages.send", {
          clientId: args.clientId,
          conversationId: args.conversationId as never,
          body: args.body,
          content,
          threadRootId: args.threadRootId as never,
          alsoSentToRoom: args.alsoSentToRoom,
          replyToId: args.replyToId as never,
        })
      }).pipe(
        Effect.catchDefect(() => Effect.fail(new Offline({ message: t("common.error") }))),
        Effect.match({
          onSuccess: (message) => Message.Sent({ clientId: args.clientId, message }),
          onFailure: (e) => Message.FailedSend({ clientId: args.clientId, reason: describeFailure(e) }),
        }),
        Effect.tap((m) => Queue.offer(queue, m)),
        Effect.andThen(Queue.end(queue)),
      ),
    ),
)

const upserted = <A extends { readonly id: string }>(e: Effect.Effect<A, Parameters<typeof describeFailure>[0]>) =>
  e.pipe(
    Effect.match({
      onSuccess: (message) => Message.Upserted({ message: message as never }),
      onFailure: (err) => Message.Failed({ reason: describeFailure(err) }),
    }),
  )

/** My votes in a poll; [] takes them back. */
export const Vote = Command.make(
  "Vote",
  { args: { messageId: Id, optionIds: Schema.Array(Id) } },
  ({ messageId, optionIds }) => upserted(call("polls.vote", { messageId: messageId as never, optionIds })),
)

export const ClosePoll = Command.make("ClosePoll", { args: { messageId: Id } }, ({ messageId }) =>
  upserted(call("polls.close", { messageId: messageId as never })),
)

export const MarkTodo = Command.make(
  "MarkTodo",
  { args: { messageId: Id, itemId: Id, done: Schema.Boolean } },
  ({ messageId, itemId, done }) => upserted(call("todos.mark", { messageId: messageId as never, itemId, done })),
)

/** The device's position, where the browser allows it. */
export const Locate = Command.make("Locate", {}, () =>
  Effect.callback<Message>((resume) => {
    if (!("geolocation" in navigator))
      return resume(Effect.succeed(Message.FailedLocate({ reason: t("attach.noLocation") })))
    navigator.geolocation.getCurrentPosition(
      (p) => resume(Effect.succeed(Message.Located({ latitude: p.coords.latitude, longitude: p.coords.longitude }))),
      () => resume(Effect.succeed(Message.FailedLocate({ reason: t("attach.noLocation") }))),
      { enableHighAccuracy: true, timeout: 10_000 },
    )
  }),
)

/** The recording in progress (one microphone): `StopRecording` ends it. */
let stopRecording: ((send: boolean) => void) | null = null
/** Shorter than this is a tap, not a hold: nothing is sent. */
const MIN_MS = 600

/**
 * Records a voice message from the microphone until `StopRecording` (Telegram's hold-to-record). Reports the time
 * every 200 ms, then RecordedVoice with the level sampled every 50 ms as the waveform, or CancelledRecording.
 */
export const RecordVoice = Command.make("RecordVoice", { args: { draftKey: Id }, stream: true }, ({ draftKey }) =>
  Stream.callback<Message>((queue) =>
    Effect.promise(async () => {
      const emit = (m: Message) => void Queue.offerUnsafe(queue, m)
      let early: boolean | null = null
      stopRecording = (send) => void (early = send)
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      } catch {
        stopRecording = null
        emit(Message.FailedRecording({ reason: t("voice.noMic") }))
        return Queue.endUnsafe(queue)
      }
      const started = performance.now()
      const chunks: Array<Blob> = []
      let ctx: AudioContext | undefined
      let analyser: AnalyserNode
      let recorder: MediaRecorder
      try {
        ctx = new AudioContext()
        analyser = ctx.createAnalyser()
        ctx.createMediaStreamSource(stream).connect(analyser)
        recorder = new MediaRecorder(stream)
        recorder.ondataavailable = (ev) => chunks.push(ev.data)
        recorder.start()
      } catch {
        // Without this the mic stays on and `recording` never clears.
        for (const track of stream.getTracks()) track.stop()
        void ctx?.close()
        stopRecording = null
        emit(Message.FailedRecording({ reason: t("voice.noMic") }))
        return Queue.endUnsafe(queue)
      }
      const frame = new Float32Array(analyser.fftSize)
      const peaks: Array<number> = []
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(frame)
        let p = 0
        for (const v of frame) p = Math.max(p, Math.abs(v))
        peaks.push(p)
        if (peaks.length % 4 === 0) emit(Message.TickedRecording({ ms: performance.now() - started }))
      }, 50)
      const finish = (send: boolean) => {
        stopRecording = null
        clearInterval(timer)
        const ms = performance.now() - started
        recorder.onstop = () => {
          for (const track of stream.getTracks()) track.stop()
          void ctx?.close()
          if (!send) emit(Message.CancelledRecording())
          else if (ms < MIN_MS) emit(Message.FailedRecording({ reason: t("voice.hold") }))
          else {
            const type = (recorder.mimeType || "audio/webm").split(";")[0]!
            const ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm"
            const file = new File(chunks, `voice.${ext}`, { type })
            emit(
              Message.RecordedVoice({
                draftKey,
                key: keepFile(file),
                name: file.name,
                type,
                size: file.size,
                durationMs: Math.round(ms),
                waveform: waveformFromSamples(Float32Array.from(peaks)),
              }),
            )
          }
          Queue.endUnsafe(queue)
        }
        recorder.stop()
      }
      stopRecording = finish
      if (early !== null) finish(early)
    }),
  ),
)

/** Ends the recording: sends it, or with `send` false throws it away. */
export const StopRecording = Command.make("StopRecording", { args: { send: Schema.Boolean } }, ({ send }) =>
  Effect.sync(() => {
    stopRecording?.(send)
    return Message.Ignored()
  }),
)

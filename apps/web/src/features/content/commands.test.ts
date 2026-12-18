import { assert, describe, it, vi } from "@effect/vitest"
import { NawahClient, type NawahClientShape } from "@nawah/client"
import { Effect, Stream } from "effect"
import { Message } from "../../app/messages.ts"
import * as CC from "./commands.ts"
import { keepFile } from "./files.ts"

const run = (client: Partial<NawahClientShape>, stream: Stream.Stream<Message, never, any>) =>
  Stream.runCollect(stream).pipe(
    Effect.provideService(NawahClient, { ...NawahClient.defaultValue(), ...client } as NawahClientShape),
  )

describe("SendContent", () => {
  it.effect("skips the files that already uploaded and sends their media ids with the rest", () =>
    Effect.gen(function* () {
      const uploaded: Array<string> = []
      const sent: Array<unknown> = []
      const key = keepFile(new File(["x"], "b.jpg", { type: "image/jpeg" }))
      const up = (k: string, mediaId?: string) => ({
        key: k,
        type: "image/jpeg",
        size: 1,
        meta: { name: k },
        preview: "",
        ...(mediaId ? { mediaId } : {}),
      })
      const cmd = CC.SendContent.make({
        clientId: "c",
        conversationId: "c1",
        body: "",
        threadRootId: null,
        alsoSentToRoom: false,
        replyToId: null,
        content: null,
        uploads: [up("gone-but-uploaded", "md_1"), up(key)],
      })
      assert.strictEqual(cmd._tag, "Stream")
      const out = yield* run(
        {
          upload: ((_f: Blob, meta: { name: string }) =>
            Effect.sync(() => (uploaded.push(meta.name), { id: "md_2" }))) as never,
          call: ((_t: string, p: unknown) => Effect.sync(() => (sent.push(p), { id: "m1" }))) as never,
        },
        cmd.stream!,
      )
      assert.deepStrictEqual(uploaded, [key])
      assert.deepStrictEqual((sent[0] as { content: unknown }).content, {
        _tag: "media",
        items: [
          { _tag: "upload", mediaId: "md_1" },
          { _tag: "upload", mediaId: "md_2" },
        ],
      })
      assert.isTrue([...out].some((m) => m._tag === "Sent"))
    }),
  )
})

describe("RecordVoice", () => {
  it.effect("a recorder that can't be set up stops the mic and says so, instead of hanging", () =>
    Effect.gen(function* () {
      const stop = vi.fn()
      const close = vi.fn()
      vi.stubGlobal("navigator", {
        mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
      })
      vi.stubGlobal(
        "AudioContext",
        class {
          close = close
          createAnalyser = () => ({ fftSize: 4 })
          createMediaStreamSource = () => ({ connect: () => {} })
        },
      )
      vi.stubGlobal(
        "MediaRecorder",
        class {
          constructor() {
            throw new Error("no recorder")
          }
        },
      )
      const out = yield* run({}, CC.RecordVoice.make({ draftKey: "c1" }).stream!).pipe(
        Effect.ensuring(Effect.sync(() => vi.unstubAllGlobals())),
      )
      assert.deepStrictEqual(
        [...out].map((m) => m._tag),
        ["FailedRecording"],
      )
      assert.strictEqual(stop.mock.calls.length, 1)
      assert.strictEqual(close.mock.calls.length, 1)
    }),
  )
})

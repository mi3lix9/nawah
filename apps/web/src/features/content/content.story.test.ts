// The attach menu, voice messages, polls, to-do lists and the media viewer, driven through the App's update.
import { assert, describe, it } from "@effect/vitest"
import { type Content, MAX_MEDIA_BYTES } from "@nawah/contracts"
import { Story } from "effect/ui/testing"
import { App } from "../../app/App.ts"
import { Message } from "../../app/messages.ts"
import type { Model, Picked } from "../../app/model.ts"
import { inRoom, msg, props, route } from "../conversation/frame.testing.ts"
import * as C from "../../app/commands.ts"
import * as CC from "./commands.ts"

const start = (model: Model) => Story.start(App, { ...props, route }).given(model)

const file = (name: string, type: string) => new File(["x"], name, { type, lastModified: 1 })
const picked = (f: File, o: Partial<Picked> = {}): Picked => ({
  key: f.name,
  name: f.name,
  type: f.type,
  size: f.size,
  url: `blob:${f.name}`,
  kind: f.type.startsWith("video/") ? "video" : f.type.startsWith("image/") ? "image" : "file",
  width: null,
  height: null,
  durationMs: null,
  ...o,
})

const voice = (durationMs: number, waveform: Array<number>) =>
  Message.RecordedVoice({
    draftKey: "c1",
    key: "f1:voice.webm",
    name: "voice.webm",
    type: "audio/webm",
    size: 9,
    durationMs,
    waveform,
  })

const pollMsg = (o: { multiple?: boolean; mine?: Array<string>; closed?: boolean; authorId?: string } = {}) =>
  msg({
    id: "m_poll",
    seq: 2,
    body: "",
    authorId: o.authorId ?? "p_ali",
    content: {
      _tag: "poll",
      poll: {
        question: "Lunch?",
        options: [
          { id: "o1", text: "Pizza" },
          { id: "o2", text: "Sushi" },
        ],
        multiple: o.multiple ?? false,
        anonymous: false,
      },
      tallies: [],
      voters: 0,
      mine: o.mine ?? [],
      closed: o.closed ?? false,
    } satisfies Content,
  })

const pendingCmd = (s: ReturnType<typeof start>, name: string) =>
  s.pending.filter((p) => p.command.name === name).map((p) => p.command.args as Record<string, unknown>)

describe("attach menu", () => {
  it("the paperclip opens it on Gallery and closes it again", () => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" }))
    assert.strictEqual(s.model.ui.attach?.tab, "gallery")
    s.send(Message.ToggledAttach({ draftKey: "c1" }))
    assert.isNull(s.model.ui.attach)
  })

  it("Escape closes the open menu and nothing else: it stays in the chat", () => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" }))
    s.send(Message.PressedEscape()).expectNone()
    assert.isNull(s.model.ui.attach)
    assert.strictEqual(s.model.route._tag, "Room")
  })

  it("a poll sends only once it has a question and two options; it goes with its flags, and the menu closes", () => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" })).send(Message.PickedAttachTab({ tab: "poll" }))
    s.send(Message.ChangedPollQuestion({ value: "Lunch?" })).send(
      Message.ChangedPollOption({ index: 0, value: "Pizza" }),
    )
    s.send(Message.SentAttach())
    assert.deepStrictEqual(s.model.ui.pending, {}, "one option isn't a poll")
    s.send(Message.AddedPollOption()).send(Message.ChangedPollOption({ index: 2, value: "Sushi" }))
    s.send(Message.ToggledPollFlag({ flag: "multiple" })).send(Message.SentAttach())
    assert.isNull(s.model.ui.attach)
    const [send] = pendingCmd(s, "SendContent")
    assert.deepStrictEqual(send?.["content"], {
      _tag: "poll",
      poll: {
        question: "Lunch?",
        options: [
          { id: "o1", text: "Pizza" },
          { id: "o3", text: "Sushi" },
        ],
        multiple: true,
        anonymous: true,
      },
    })
    assert.strictEqual(s.model.ui.pending["s1-0"]?.content?._tag, "poll")
    s.expectExact(CC.SendContent)
  })

  it("an option can't go below two, nor a to-do list below one item", () => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" })).send(Message.RemovedPollOption({ index: 0 }))
    assert.strictEqual(s.model.ui.attach?.poll.options.length, 2)
    s.send(Message.RemovedTodoItem({ index: 0 })).send(Message.RemovedTodoItem({ index: 0 }))
    assert.strictEqual(s.model.ui.attach?.todo.items.length, 1)
  })

  it("picked photos are selected in order; one tapped again leaves; they upload with the caption and show progress", () => {
    const a = file("a.jpg", "image/jpeg")
    const b = file("b.mp4", "video/mp4")
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" })).send(Message.ClickedAttachPick({ source: "gallery" }))
    s.keepPending(s.pending[0]!.command as never)
    s.send(Message.ProbedFiles({ items: [picked(a, { width: 4, height: 3 }), picked(b, { durationMs: 5000 })] }))
    assert.deepStrictEqual(
      s.model.ui.attach?.selected.map((p) => p.key),
      ["a.jpg", "b.mp4"],
    )
    s.send(Message.ToggledPicked({ key: "a.jpg" })).send(Message.ToggledPicked({ key: "a.jpg" }))
    assert.deepStrictEqual(
      s.model.ui.attach?.selected.map((p) => p.key),
      ["b.mp4", "a.jpg"],
      "back at the end",
    )
    s.send(Message.ChangedCaption({ value: "trip" })).send(Message.SentAttach())
    const [send] = pendingCmd(s, "SendContent")
    assert.strictEqual(send?.["body"], "trip")
    assert.deepStrictEqual(
      (send!["uploads"] as Array<{ meta: unknown }>).map((u) => u.meta),
      [
        { name: "b.mp4", durationMs: 5000 },
        { name: "a.jpg", width: 4, height: 3 },
      ],
    )
    assert.strictEqual(s.model.ui.pending["s1-0"]?.progress, 0)
    s.send(Message.UploadProgressed({ clientId: "s1-0", fraction: 0.5 }))
    assert.strictEqual(s.model.ui.pending["s1-0"]?.progress, 0.5)
  })

  it("another tab starts with nothing picked", () => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" }))
    s.send(Message.ProbedFiles({ items: [picked(file("a.jpg", "image/jpeg"))] }))
    s.send(Message.PickedAttachTab({ tab: "file" }))
    assert.deepStrictEqual(s.model.ui.attach?.pool, [])
    assert.deepStrictEqual(s.model.ui.attach?.selected, [])
  })

  it("dropped files open it: photos on Gallery, audio on Audio, anything else on File; they are measured first", () => {
    const pdf = file("r.pdf", "application/pdf")
    const s = start(inRoom())
    s.send(Message.DroppedFiles({ draftKey: "c1", files: [file("a.png", "image/png"), pdf] }))
    assert.strictEqual(s.model.ui.attach?.tab, "file")
    s.expectExact(CC.ProbeFiles)
    const t = start(inRoom())
    t.send(Message.DroppedFiles({ draftKey: "c1", files: [file("a.png", "image/png")] }))
    assert.strictEqual(t.model.ui.attach?.tab, "gallery")
    t.expectExact(CC.ProbeFiles)
    const u = start(inRoom())
    u.send(Message.DroppedFiles({ draftKey: "c1", files: [file("s.mp3", "audio/mpeg")] }))
    assert.strictEqual(u.model.ui.attach?.tab, "audio")
    u.expectExact(CC.ProbeFiles)
  })

  it("a member picked on Contact is sent at once as their card", () => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" })).send(Message.PickedAttachTab({ tab: "contact" }))
    s.send(Message.PickedContactMember({ memberId: "p_ben" }))
    assert.deepStrictEqual(pendingCmd(s, "SendContent")[0]?.["content"], {
      _tag: "contact",
      contact: { name: "Ben", phone: null, email: null, memberId: "p_ben" },
    })
    s.expectExact(CC.SendContent)
  })

  it("a retry keeps the media ids of the files that already uploaded", () => {
    const s = start(inRoom())
    s.send(voice(3000, [1, 2]))
    s.expectExact(CC.SendContent)
    s.send(Message.UploadedFile({ clientId: "s1-0", key: "f1:voice.webm", mediaId: "md_1" }))
    s.send(Message.FailedSend({ clientId: "s1-0", reason: "Offline" })).keepPending(C.ExpireToast)
    s.send(Message.ClickedRetry({ clientId: "s1-0" }))
    const again = pendingCmd(s, "SendContent").at(-1)!
    assert.strictEqual((again["uploads"] as Array<{ mediaId?: string }>)[0]?.mediaId, "md_1")
  })

  it("files over the size limit are refused when dropped or picked, before any probe or upload", () => {
    const big = file("huge.mov", "video/quicktime")
    Object.defineProperty(big, "size", { value: MAX_MEDIA_BYTES + 1 })
    const s = start(inRoom())
    s.send(Message.DroppedFiles({ draftKey: "c1", files: [big] })).expectNone()
    assert.strictEqual(s.model.ui.attach?.error, "That file is over 100 MB.")
    s.send(Message.PickedFiles({ files: [big] })).expectNone()
    const ok = file("a.jpg", "image/jpeg")
    s.send(Message.PickedFiles({ files: [big, ok] }))
    assert.deepStrictEqual(
      (pendingCmd(s, "ProbeFiles")[0]!["files"] as Array<File>).map((f) => f.name),
      ["a.jpg"],
    )
    assert.strictEqual(s.model.ui.attach?.error, "That file is over 100 MB.")
  })

  it("a location fills from the device, or says why it couldn't", () => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" })).send(Message.PickedAttachTab({ tab: "location" }))
    s.send(Message.ClickedLocate()).expectExact(CC.Locate).keepPending(CC.Locate)
    assert.isTrue(s.model.ui.attach?.location.locating)
    s.resolve(CC.Locate, Message.Located({ latitude: 24.7136, longitude: 46.6753 }))
    assert.strictEqual(s.model.ui.attach?.location.latitude, "24.713600")
    s.send(Message.ClickedLocate()).expectExact(CC.Locate).keepPending(CC.Locate)
    s.resolve(CC.Locate, Message.FailedLocate({ reason: "no" }))
    assert.strictEqual(s.model.ui.attach?.error, "no")
    assert.isFalse(s.model.ui.attach?.location.locating)
  })

  it("a failed content send retries the same message with its uploads", () => {
    const s = start(inRoom())
    s.send(voice(3000, [1, 2]))
    s.expectExact(CC.SendContent)
    s.send(Message.FailedSend({ clientId: "s1-0", reason: "Offline" })).keepPending(C.ExpireToast)
    s.send(Message.ClickedRetry({ clientId: "s1-0" }))
    const [again] = pendingCmd(s, "SendContent")
    assert.strictEqual(again?.["clientId"], "s1-0")
    assert.deepStrictEqual((again!["uploads"] as Array<{ meta: unknown }>)[0]?.meta, {
      name: "voice.webm",
      kind: "voice",
      durationMs: 3000,
      waveform: [1, 2],
    })
  })
})

describe("voice", () => {
  it("holding the mic records; sliding toward the line's start past 120px cancels on release", () => {
    const s = start(inRoom())
    s.send(Message.PressedMic({ draftKey: "c1", x: 500 }))
    s.expectExact(CC.RecordVoice.make({ draftKey: "c1" })).keepPending(CC.RecordVoice)
    s.send(Message.MovedMic({ x: 420 }))
    assert.isFalse(s.model.ui.recording?.cancelling)
    s.send(Message.MovedMic({ x: 360 }))
    assert.isTrue(s.model.ui.recording?.cancelling)
    s.send(Message.ReleasedMic({ cancel: false })).expectHas(CC.StopRecording.make({ send: false }))
    s.resolve(CC.StopRecording, Message.Ignored())
    s.send(Message.CancelledRecording())
    assert.isNull(s.model.ui.recording)
  })

  it("letting go sends it", () => {
    const s = start(inRoom())
    s.send(Message.PressedMic({ draftKey: "c1", x: 500 }))
      .expectExact(CC.RecordVoice)
      .keepPending(CC.RecordVoice)
    s.send(Message.TickedRecording({ ms: 1200 }))
    assert.strictEqual(s.model.ui.recording?.ms, 1200)
    s.send(Message.ReleasedMic({ cancel: false })).expectHas(CC.StopRecording.make({ send: true }))
    s.resolve(CC.StopRecording, Message.Ignored())
    s.send(voice(1200, []))
    assert.isNull(s.model.ui.recording)
    s.expectHas(CC.SendContent)
  })
})

describe("polls and to-do lists", () => {
  it("a single-answer poll votes on tap", () => {
    const s = start(inRoom({ messages: [pollMsg()] }))
    s.send(Message.ClickedPollOption({ messageId: "m_poll", optionId: "o2" }))
    s.expectExact(CC.Vote.make({ messageId: "m_poll", optionIds: ["o2"] }))
  })

  it("a multiple-answer poll collects picks, then Vote sends them", () => {
    const s = start(inRoom({ messages: [pollMsg({ multiple: true })] }))
    s.send(Message.ClickedPollOption({ messageId: "m_poll", optionId: "o1" }))
    s.send(Message.ClickedPollOption({ messageId: "m_poll", optionId: "o2" }))
    s.send(Message.ClickedPollOption({ messageId: "m_poll", optionId: "o1" }))
    assert.deepStrictEqual(s.model.ui.pollPicks["m_poll"], ["o2"])
    s.send(Message.ClickedVote({ messageId: "m_poll" })).expectExact(
      CC.Vote.make({ messageId: "m_poll", optionIds: ["o2"] }),
    )
    assert.isUndefined(s.model.ui.pollPicks["m_poll"])
  })

  it("a closed poll takes no votes; Retract sends none; Close closes", () => {
    const closed = start(inRoom({ messages: [pollMsg({ closed: true })] }))
    closed.send(Message.ClickedPollOption({ messageId: "m_poll", optionId: "o1" })).expectNone()
    const s = start(inRoom({ messages: [pollMsg({ mine: ["o1"] })] }))
    s.send(Message.ClickedRetractVote({ messageId: "m_poll" })).expectExact(
      CC.Vote.make({ messageId: "m_poll", optionIds: [] }),
    )
    s.resolve(CC.Vote, Message.Failed({ reason: "x" }))
      .expectExact(C.ExpireToast)
      .keepPending(C.ExpireToast)
    s.send(Message.ClickedClosePoll({ messageId: "m_poll" })).expectHas(CC.ClosePoll.make({ messageId: "m_poll" }))
  })

  it("an item marked sends the mark", () => {
    const s = start(inRoom())
    s.send(Message.ClickedTodoItem({ messageId: "m_todo", itemId: "i1", done: true }))
    s.expectExact(CC.MarkTodo.make({ messageId: "m_todo", itemId: "i1", done: true }))
  })
})

describe("media viewer", () => {
  it("moves between an album's items and stops at its ends", () => {
    const item = (id: string) => ({
      id,
      kind: "image",
      contentType: "image/png",
      name: "p.png",
      size: 1,
      width: 1,
      height: 1,
      durationMs: null,
      waveform: null,
    })
    const album = msg({ id: "m_al", seq: 2, body: "", content: { _tag: "media", items: [item("md_1"), item("md_2")] } })
    const s = start(inRoom({ messages: [album] }))
    s.send(Message.OpenedMedia({ messageId: "m_al", index: 0 })).send(Message.MovedMedia({ delta: -1 }))
    assert.deepStrictEqual(s.model.ui.sheet, { _tag: "MediaViewer", messageId: "m_al", index: 0, zoom: false })
    s.send(Message.MovedMedia({ delta: 1 }))
      .send(Message.ToggledZoom())
      .send(Message.MovedMedia({ delta: 1 }))
    assert.deepStrictEqual(s.model.ui.sheet, { _tag: "MediaViewer", messageId: "m_al", index: 1, zoom: true })
  })
})

describe("kept files", () => {
  const released = (s: ReturnType<typeof start>) =>
    pendingCmd(s, "ReleaseFiles").flatMap((a) => (a["items"] as Array<{ key: string }>).map((i) => i.key))
  const openWith = (...names: Array<string>) => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" }))
    s.send(Message.ProbedFiles({ items: names.map((n) => picked(file(n, "image/jpeg"))) }))
    return s
  }

  it("closing the menu without sending releases what was picked", () => {
    const s = openWith("a.jpg", "b.jpg")
    s.send(Message.ClosedAttach())
    assert.deepStrictEqual(released(s), ["a.jpg", "b.jpg"])
  })

  it("another tab, Escape and the paperclip release it too", () => {
    const tab = openWith("a.jpg")
    tab.send(Message.PickedAttachTab({ tab: "file" }))
    assert.deepStrictEqual(released(tab), ["a.jpg"])
    const esc = openWith("a.jpg")
    esc.send(Message.PressedEscape())
    assert.deepStrictEqual(released(esc), ["a.jpg"])
    const clip = openWith("a.jpg")
    clip.send(Message.ToggledAttach({ draftKey: "c1" }))
    assert.deepStrictEqual(released(clip), ["a.jpg"])
  })

  it("sending releases the unselected at once; the sent stay for a retry until the message is sent", () => {
    const s = openWith("a.jpg", "b.jpg", "c.jpg")
    s.send(Message.ToggledPicked({ key: "c.jpg" })).send(Message.SentAttach())
    assert.deepStrictEqual(released(s), ["c.jpg"])
    s.expectExact(CC.SendContent, CC.ReleaseFiles).resolve(CC.ReleaseFiles, Message.Ignored())
    s.send(Message.FailedSend({ clientId: "s1-0", reason: "offline" }))
    assert.deepStrictEqual(released(s), [], "a failed message keeps its files for Retry")
    for (const p of s.pending) s.keepPending(p.command as never)
    s.send(Message.Sent({ clientId: "s1-0", message: msg({ id: "m_new", seq: 9 }) }))
    assert.deepStrictEqual(released(s), ["a.jpg", "b.jpg"])
  })

  it("an image the server won't store as one is not picked in Gallery", () => {
    const s = start(inRoom())
    s.send(Message.ToggledAttach({ draftKey: "c1" }))
    s.send(Message.PickedFiles({ files: [file("a.svg", "image/svg+xml"), file("b.png", "image/png")] }))
    assert.strictEqual(
      s.model.ui.attach?.error,
      "Gallery takes photos (JPEG, PNG, WebP, GIF) and videos. Use File for others.",
    )
    s.expectExact(CC.ProbeFiles)
    assert.deepStrictEqual(
      (pendingCmd(s, "ProbeFiles")[0]!["files"] as Array<File>).map((f) => f.name),
      ["b.png"],
    )
  })

  it("dropped with a photo, an svg goes to File with all the rest, never mixed into an album", () => {
    const s = start(inRoom())
    s.send(
      Message.DroppedFiles({ draftKey: "c1", files: [file("a.png", "image/png"), file("b.svg", "image/svg+xml")] }),
    )
    assert.strictEqual(s.model.ui.attach?.tab, "file")
    const only = start(inRoom())
    only.send(Message.DroppedFiles({ draftKey: "c1", files: [file("b.svg", "image/svg+xml")] }))
    assert.strictEqual(only.model.ui.attach?.tab, "file")
  })
})

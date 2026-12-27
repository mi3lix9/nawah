import { expect, test } from "one/test"
import { voiceRecorder } from "../src/features/conversation/attach/recorder.ts"

const gate = () => {
  let open!: (ok: boolean) => void
  const p = new Promise<boolean>((r) => (open = r))
  return { p, open }
}

const mic = (start: () => Promise<boolean>) => {
  const log: Array<string> = []
  let recording = false
  const rec = voiceRecorder({
    start: async () => {
      const ok = await start()
      if (ok) {
        if (recording) throw new Error("stop the current audio operation first")
        recording = true
        log.push("start")
      }
      return ok
    },
    stop: async (send: boolean) => {
      if (!recording) throw new Error("not ready")
      recording = false
      log.push(send ? "stop+send" : "stop+discard")
      return send ? "voice" : null
    },
  })
  return { rec, log, on: () => recording }
}

const nobody = () => {}

test("a release before the mic has started stops it once it does", async () => {
  const g = gate()
  const m = mic(() => g.p)
  const ended = m.rec.begin(nobody).end(true)
  g.open(true)
  await ended
  expect(m.on()).toBe(false)
  expect(m.log).toEqual(["start", "stop+send"])
})

test("a press that starts after a quick tap waits for the first to stop", async () => {
  const g = gate()
  const m = mic(() => g.p)
  void m.rec.begin(nobody).end(false)
  const second = m.rec.begin(nobody)
  g.open(true)
  expect(await second.started).toBe(true)
  expect(m.log).toEqual(["start", "stop+discard", "start"])
  expect(await second.end(true)).toBe("voice")
})

test("a second recording ends the first, whose maker gets it; the first can't end the second", async () => {
  const m = mic(async () => true)
  let kept: Promise<string | null> | null = null
  const first = m.rec.begin((v) => (kept = v as Promise<string | null>))
  await first.started
  const second = m.rec.begin(nobody)
  expect(await second.started).toBe(true)
  expect(await kept).toBe("voice")
  expect(await first.end(true)).toBe(null)
  expect(m.on()).toBe(true)
  await second.end(false)
  expect(m.on()).toBe(false)
  expect(m.log).toEqual(["start", "stop+send", "start", "stop+discard"])
})

test("a denied mic ends with nothing to stop", async () => {
  const m = mic(async () => false)
  const take = m.rec.begin(nobody)
  expect(await take.started).toBe(false)
  expect(await take.end(true)).toBe(null)
  expect(m.log).toEqual([])
})

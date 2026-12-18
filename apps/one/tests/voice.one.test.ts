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

test("a release before the mic has started stops it once it does", async () => {
  const g = gate()
  const m = mic(() => g.p)
  void m.rec.begin()
  const ended = m.rec.end(true)
  g.open(true)
  await ended
  expect(m.on()).toBe(false)
  expect(m.log).toEqual(["start", "stop+send"])
})

test("a press that starts after a quick tap waits for the first to stop", async () => {
  const g = gate()
  const m = mic(() => g.p)
  void m.rec.begin()
  void m.rec.end(false)
  const second = m.rec.begin()
  g.open(true)
  expect(await second).toBe(true)
  expect(m.log).toEqual(["start", "stop+discard", "start"])
  expect(await m.rec.end(true)).toBe("voice")
})

test("a denied mic ends with nothing to stop", async () => {
  const m = mic(async () => false)
  expect(await m.rec.begin()).toBe(false)
  expect(await m.rec.end(true)).toBe(null)
  expect(m.log).toEqual([])
})

test("end without a press does nothing", async () => {
  const m = mic(async () => true)
  expect(await m.rec.end(true)).toBe(null)
})

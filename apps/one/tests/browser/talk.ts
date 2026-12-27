// A conversation in the browser tests: its messages, and what the fake server knows of it.
import { open, sleep, SLIDE, until } from "./app.ts"

export const LONG = 150_000
export type App = Awaited<ReturnType<typeof open>>

const MAIN = `const main = pane("main"); const log = main.querySelector("[role=log]"); const all = [...main.querySelectorAll("[data-message-id]")]; const msgWith = (t) => all.find((e) => e.textContent.includes(t));`
export const inChat = <A>(app: App, body: string) => app.read<A>(`${MAIN} ${body}`)
export const focus = (app: App) =>
  app.read<string>(
    'const e = document.activeElement; return e.isContentEditable ? "composer:" + e.textContent : (e.getAttribute("aria-label") ?? e.textContent)',
  )
export const openChat = async (app: App, name: string) => {
  await app.tap(name)
  await sleep(SLIDE)
  await until("the messages", () =>
    inChat<boolean>(app, 'return all.length > 0 && getComputedStyle(log).opacity !== "0"'),
  )
}

const FAKE = `const d = nawahFake; const chat = (id) => [...d.conversations.values()].findLast((x) => x.kind === "chat" && d.participants.get(x.id).has(id)); const list = (c) => d.messages.get(c.id) ?? []; const say = (c, authorId, body, more) => { const m = d.insertMessage({ conversationId: c.id, authorId, body, ...more }); d.emit({ _tag: "MessageUpserted", message: m }); return m };`
/** Runs in the page with the fake server: `d`, a Chat by its person, its messages, and somebody saying something. */
export const onServer = <A>(app: App, body: string) => app.read<A>(`${FAKE} ${body}`)

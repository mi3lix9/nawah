// The shell in a real browser, with the app's fake data. `one test --target web`.
import { expect, open, test } from "one/test"

const web = { targets: ["web"] as const }
/** Long enough for a pane to slide and its page to be drawn. */
const SLIDE = 1200

const start = async (path: string, width: number, height: number) => {
  const app = await open({ path: `${path}?fake=1`, width, height })
  for (let i = 0; i < 20 && (await app.getByRole("link", { name: "Contacts" }).count()) === 0; i++)
    await app.clock.advance(250)
  return app
}

test(
  "one pane: Back from a Bot chat shows the list, not an empty screen",
  async () => {
    const app = await start("/", 390, 844)
    await app.getByRole("link", { name: "Atlas, Bot" }).tap()
    await app.clock.advance(SLIDE)
    // The list is under the chat: out of reach, for the keyboard and a screen reader too.
    await expect(app.getByRole("link", { name: "Mama, Pinned" })).toHaveCount(0)
    await app.getByRole("button", { name: "Back" }).tap()
    await app.clock.advance(SLIDE)
    await expect(app.getByRole("link", { name: "Mama, Pinned" })).toExist()
    await expect(app.getByRole("link", { name: "Contacts" })).toExist()
    await expect(app.getByRole("button", { name: "Back" })).toHaveCount(0)
  },
  web,
)

test(
  "a phone on its side has the list and the chat, and more than one row",
  async () => {
    const app = await start("/", 844, 390)
    await app.getByRole("link", { name: "Atlas, Bot" }).tap()
    await app.clock.advance(SLIDE)
    for (const name of ["Mama, Pinned", "Hussein Al-Hakim, Unread", "Contacts"])
      await expect(app.getByRole("link", { name })).toExist()
    // Beside its list a chat needs no Back; its first button hides the list.
    await expect(app.getByRole("button", { name: "Back" })).toHaveCount(0)
    await app.getByRole("button", { name: "Hide the chat list (⌘B)" }).tap()
    await app.clock.advance(SLIDE)
    // The photos stay, to open another chat; the tabs come back with the list.
    await expect(app.getByRole("link", { name: "Mama, Pinned" })).toExist()
    await expect(app.getByRole("link", { name: "Contacts" })).toHaveCount(0)
    await app.getByRole("button", { name: "Show the chat list (⌘B)" }).tap()
    await app.clock.advance(SLIDE)
    await expect(app.getByRole("link", { name: "Contacts" })).toExist()
  },
  web,
)

test(
  "a link to a Settings page opens over the Settings list, and Back leads to it",
  async () => {
    const app = await open({ path: "/settings/language?fake=1", width: 390, height: 844 })
    const back = app.getByRole("button", { name: "Back to Settings" })
    for (let i = 0; i < 20 && (await back.count()) === 0; i++) await app.clock.advance(250)
    await back.tap()
    await app.clock.advance(SLIDE)
    await expect(app.getByRole("link", { name: "Contacts" })).toExist()
    await expect(back).toHaveCount(0)
  },
  web,
)

// The shell in a real browser, with the app's fake data. `one test --target web`.
import { expect, open, test } from "one/test"

const web = { targets: ["web"] as const }
/** Long enough for a pane to slide and its page to be drawn. */
const SLIDE = 1200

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

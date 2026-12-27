// What is on the screen after some steps: `bun probe.ts "/settings > Set a status" [390] [light|dark|ar] [picture.png]`.
import { launch, newTab } from "./browser.ts"
import { HEIGHTS } from "./sizes.ts"
import { go } from "./steps.ts"

const [how, width = "390", mode = "light", file = "/tmp/qa-probe.png"] = process.argv.slice(2)
const browser = await launch()
const tab = await newTab(browser)
try {
  const look = { width: Number(width), height: HEIGHTS[Number(width)] ?? 900, mode: mode as "light" }
  await go(tab, process.env["APP_URL"] ?? "http://localhost:4470", how!, look)
} catch (e) {
  console.log("STOPPED", String(e))
}
console.log(
  await tab.run("location.pathname + location.search"),
  "·",
  await tab.run("qa.describe(document.activeElement)"),
)
console.log((await tab.run<ReadonlyArray<string>>("qa.list()")).join(" | "))
console.log(tab.errors().join("\n"))
await tab.shot(file)
await browser.close()

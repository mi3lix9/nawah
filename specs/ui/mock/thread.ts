// bun thread.ts: builds the app, then prototype.html: one self-contained file with a picker of every entry around it.
await import("./build.ts")
const entries = await Bun.file("entries.json").json(), app = await Bun.file("dist.html").text()
const board = (await Bun.file("board.html").text()).replace("/*ENTRIES*/[]", () => JSON.stringify(entries.map(({ replaces, ...e }: any) => e)).replaceAll("</", "<\\/")).replace("/*APP*/", () => Buffer.from(app).toString("base64"))
await Bun.write("prototype.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Chat interface prototype</title></head><body>${board}</body></html>`)
const size = Bun.file("prototype.html").size
if (size > 3 * 1024 * 1024) throw `prototype.html is ${size} bytes, over 3 MB`
console.log("prototype.html", size, entries.length, "entries")

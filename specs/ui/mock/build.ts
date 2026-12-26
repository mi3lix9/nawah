// bun build.ts: the app's own tokens, themes, fonts and icons, the kit and every area, into dist.html (one file).
// Tokens, themes and icons are the app's own, from packages/ui/src.
const R = import.meta.dir + "/../../../packages/ui/src/"
const T: any = await import(R + "theme.ts"), I: any = await import(R + "iconPaths.ts"), W: any = await import(R + "wallpaper.ts")
const vars = (s: string) => Object.entries(T.themeTokens(T.DEFAULT_THEME, s)).map(([k, v]) => `--${k}:${v};`).join("")
const tokens = (await Bun.file(R + "tokens.css").text()).replace(/:root\[data-theme="system"\]/g, ":root[data-none]").replace(/:root:not\(\[data-theme[^{]*\{/g, ":root[data-none] {")
const face = async (f: string, fam: string, w: number, range: string) => `@font-face{font-family:"${fam}";font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${Buffer.from(await Bun.file(`fonts/${f}-${w}.woff2`).arrayBuffer()).toString("base64")}) format("woff2");unicode-range:${range}}`
const fonts = (await Promise.all([400, 500, 600, 700].flatMap((w) => [face("inter", "Inter", w, "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"), face("plex-ar", "IBM Plex Sans Arabic", w, "U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC")]))).join("\n")
await Bun.write("gen.css", `${tokens}\n:root{${vars("light")}}\n:root[data-theme="dark"]{${vars("dark")}}`)
// every ready theme's real tokens, light and dark, for the Theme page
const themes: any = {}
for (const p of T.PRESETS) { themes[p.name] = { pat: p.wallpaper?.pattern || "", str: p.wallpaper?.intensity ?? 50 }
  for (const s of ["light", "dark"]) { const k = T.themeTokens(p, s); delete k["wallpaper-pattern"]; delete k["wallpaper-dim"]; const cols = p.wallpaper ? k.wallpaper.match(/#[0-9a-f]{6}/g) : null; themes[p.name][s] = { k, ink: cols ? [T.patternInk(cols, s, 0), T.patternInk(cols, s, 100)] : null } } }
const pats = Object.fromEntries(W.PATTERN_IDS.map((id: string) => [id, W.patternUrl(id, "#123456", 0.987)]))
const people = [...new Set((await Bun.file("kit.js").text()).match(/#[0-9a-f]{6}/g))]
await Bun.write("gen.js", `const ICONS=${JSON.stringify(I.paths)},MIRRORED=${JSON.stringify([...I.MIRRORED])},THEMES=${JSON.stringify(themes)},PATTERNS=${JSON.stringify(pats)},NAMES=${JSON.stringify(Object.fromEntries(people.map((c) => [c, T.nameColor(c)])))};`)
const areas = (ext: string) => [...new Bun.Glob(`screens/*.${ext}`).scanSync(".")].sort()
const read = async (list: string[]) => (await Promise.all(list.map((f) => Bun.file(f).text()))).join("\n")
const js = await read(["gen.js", "kit-icons.js", "kit.js", "kit-pieces.js", "kit-art.js", "kit-talk.js", ...areas("js"), "start.js"])
const css = await read(["gen.css", "kit.css", ...areas("css")])
new Function(js) // a broken file stops here, not in the browser
await Bun.write("dist.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Chat rebuild prototype</title><style>${fonts}\n${css}</style></head><body><div id="app"></div><script>${js}</script></body></html>`)
// the same without the embedded fonts: loads faster, for checks of behaviour only
await Bun.write("dist-check.html", (await Bun.file("dist.html").text()).replace(fonts, "*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;mask-image:none!important;-webkit-mask-image:none!important}"))
console.log("dist.html", Bun.file("dist.html").size)

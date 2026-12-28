import { expect, test } from "one/test"
import { compare, findRaw, lowered } from "../scripts/tokenRules.ts"

const found = (source: string, path = "src/a.tsx") => findRaw(path, source).map((x) => `${x.line} ${x.found}`)

test("raw values are found with their line", () => {
  expect(
    found('<p className="flex text-[13px] text-muted" />\n<b className="rounded-[10px] text-white/70" />'),
  ).toEqual(["1 text-[13px]", "2 text-white/70", "2 rounded-[10px]"])
  expect(found('<i className="bg-red-500 hover:border-t-zinc-200 dark:from-black" />')).toEqual([
    "1 bg-red-500",
    "1 border-t-zinc-200",
    "1 from-black",
  ])
  expect(found('const c = { a: "#fff", b: "#1C2733cc" }')).toEqual(["1 #fff", "1 #1C2733cc"])
  expect(found('<i className="bg-[#111] rounded-t-[4px] rounded-es-[7px]" />')).toEqual([
    "1 #111]",
    "1 rounded-t-[4px]",
    "1 rounded-es-[7px]",
  ])
  expect(found('<i className="text-accent duration-200 delay-75 ease-out" />')).toEqual([
    "1 text-accent",
    "1 duration-200",
    "1 delay-75",
    "1 ease-out",
  ])
  expect(found('style={{ transition: "opacity 120ms cubic-bezier(0.2, 0, 0, 1)" }}').length).toBe(2)
  expect(found("x.setSource(Values.spring(0))\nx.setSource(Values.timing(1, { duration: 220 }))").length).toBe(2)
})

test("a size in px, an old type size and a color written as a variable are seen", () => {
  expect(found('<i className="h-[34px] md:max-w-[440px] -mt-1 min-w-[1.5rem]" />')).toEqual([
    "1 h-[34px]",
    "1 max-w-[440px]",
    "1 min-w-[1.5rem]",
  ])
  expect(found('<b className="text-xl text-lg text-base text-title" />').length).toBe(3)
  expect(found('<b className="text-[var(--ink)] bg-[var(--bg)] text-ink" />').length).toBe(3)
  // A line of 1 or 2, a share of the window, a calculation.
  expect(found('<i className="h-[2px] max-h-[90%] w-[min(760px,100vw)]" />')).toEqual([])
})

test("color functions, named colors, odd spacing, inline type and radii, springs", () => {
  expect(found('style={{ color: "white", background: "rgb(0 0 0 / 0.5)" }}')).toEqual(["1 rgb(0", "1 white"])
  expect(found("a { border: 1px solid black; box-shadow: 0 1px hsl(0 0% 0%); }", "src/a.css").length).toBe(2)
  expect(found('<i className="p-[13px] -mt-[3px] gap-x-[0.4rem] space-y-[5px]" />').length).toBe(4)
  expect(found("style={{ fontSize: 13, borderTopLeftRadius: 8, borderRadius: '10px' }}").length).toBe(3)
  expect(found("const s = { stiffness: 380, damping: 32 }")).toEqual(["1 stiffness:"])
  expect(found("const s = { stiffness: 380 }", "src/motion/spring.ts")).toEqual([])
})

test("a button as tall as a finger centers its words itself", () => {
  expect(found('<button className={cn("min-h-hit px-3 text-sub", press)} />').length).toBe(1)
  expect(found('<button className="min-h-hit min-w-0 flex-1 text-sub" />').length).toBe(1)
  expect(found('<button className="flex min-h-hit items-center text-sub" />')).toEqual([])
  expect(found('<h1 className="min-h-hit flex-1 py-2 text-title" />')).toEqual([])
})

test("tokens, layout and data pass", () => {
  const fine = [
    '<p className="p-3 text-name text-accent-text bg-accent rounded-card h-hit ease-snappy duration-snappy" />',
    '<p className="bg-ink/8 rounded-full text-center w-10.5" />',
    'const a = { href: "/feed#add", id: "a#bcd-e", accept: "image/*", ok: "https://x.dev/#fade" }',
    "setTimeout(close, 200)",
    'const a = "write #add or #fade", b = <p>a #bed for the guest</p>',
    '<p className="pb-[env(safe-area-inset-bottom)] p-[max(1rem,3vw)]" />',
    'const words = { colorName: t("theme.red"), green: true, background: "var(--bg)" }',
    "style={{ borderRadius: radius, fontSize: size * 0.5, border: '1px solid var(--rule)' }}",
    "const m = { durationMs: 1200, bytes: 5 }",
    "background: linear-gradient(90deg, var(--bg), transparent)",
    "void spring(x, 0, snappy, velocity)",
  ]
  for (const line of fine) expect(found(line)).toEqual([])
})

test("comments don't count, and code after an image/* string still does", () => {
  expect(found("// was #fff, 200ms\n/* text-[13px]\n rounded-[2px] */ const a = 1")).toEqual([])
  expect(found('accept="image/*" /* x */ className="text-[13px]"')).toEqual(["1 text-[13px]"])
})

test("CSS: seconds and curves too, and only the motion module starts a bare spring", () => {
  expect(found("a { transition: opacity 0.2s ease-in-out; }", "src/a.css").length).toBe(2)
  expect(found("a { transition: opacity var(--fade-time) var(--spring-snappy); }", "src/a.css")).toEqual([])
  expect(found("Values.spring(to, token)", "src/motion/spring.ts")).toEqual([])
  expect(found("Values.spring(to, token)", "src/motion/drag.ts").length).toBe(1)
})

test("a count may only go down", () => {
  const allowed = { "src/a.tsx": 3, "src/b.tsx": 2, "src/gone.tsx": 1 }
  // More than allowed, or a file that isn't on the list, fails.
  expect(compare({ "src/a.tsx": 4, "src/b.tsx": 2, "src/gone.tsx": 1, "src/new.tsx": 1 }, allowed)).toEqual({
    over: ["src/a.tsx", "src/new.tsx"],
    under: [],
  })
  // Fewer must be written down, or it could come back.
  const better = { "src/a.tsx": 1, "src/b.tsx": 2 }
  expect(compare(better, allowed)).toEqual({ over: [], under: ["src/a.tsx", "src/gone.tsx"] })
  expect(lowered(better, allowed)).toEqual({ "src/a.tsx": 1, "src/b.tsx": 2 })
  // --update never raises a number or adds a file.
  expect(lowered({ "src/a.tsx": 9, "src/new.tsx": 5 }, allowed)).toEqual({ "src/a.tsx": 3 })
})

test("spacing off the scale, shadcn's text sizes and radii", () => {
  expect(found('<i className="gap-0.5 py-1.5 px-2.5 mt-3.5 p-0 -mb-2 pt-10 ps-5" />')).toEqual([])
  expect(found('<i className="max-md:px-3.25 -mt-5.5 py-px gap-7 space-y-12" />')).toEqual([
    "1 px-3.25",
    "1 -mt-5.5",
    "1 py-px",
    "1 gap-7",
    "1 space-y-12",
  ])
  expect(found('<i className="text-xs md:text-sm rounded-md rounded-t-lg rounded-xl" />')).toEqual([
    "1 text-xs",
    "1 text-sm",
    "1 rounded-md",
    "1 rounded-t-lg",
    "1 rounded-xl",
  ])
})

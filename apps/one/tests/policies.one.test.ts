import { examplePolicies } from "@nawah/client/fake"
import type { PolicyDoc } from "@nawah/contracts"
import { policyDoc } from "@nawah/contracts/policies"
import { parityIssues } from "@nawah/ui/i18n"
import { expect, test } from "one/test"
import { policyHtml, policyPageOf, withPolicy } from "../src/app/policyHtml.ts"
import { parseRoute, policyHref } from "../src/app/route.ts"
import { parentOf } from "../src/app/trail.ts"
import { pageOfHref, spansOf } from "../src/features/policies/spans.ts"
import { policyAr, policyEn } from "../src/features/policies/words.ts"
import { allAr, allEn } from "../src/i18n.ts"

const doc: PolicyDoc = {
  page: "terms",
  lang: "ar",
  title: "Terms <1>",
  effective: null,
  blocks: [
    { type: "heading", text: "A & B" },
    { type: "text", line: [{ text: "See " }, { text: "rules", href: "/rules" }, { text: "!", bold: true }] },
    { type: "list", items: [[{ text: "one" }]] },
    { type: "table", head: ["What"], rows: [[[{ text: '"x"' }]]] },
  ],
}

test("each policy has an address of its own, and Back from it leads to Help and about", () => {
  for (const page of ["privacy", "terms", "rules", "child-safety", "support"] as const) {
    const route = parseRoute(policyHref(page))
    expect(route).toEqual({ _tag: "Policy", page })
    expect(parentOf(route, null, policyHref(page), false)).toBe("/settings/about")
    expect(policyPageOf(`/${page}/`)).toBe(page)
  }
  expect(parseRoute("/privacy/x")._tag).toBe("NotFound")
  expect(parseRoute("/settings/privacy")._tag).toBe("SettingsPage")
  expect(policyPageOf("/settings/privacy")).toBe(null)
})

test("the policy is in the page for readers without JavaScript, with nothing of it read as HTML", () => {
  const html = policyHtml(doc)
  expect(html.includes('<article lang="ar" dir="rtl"><h1>Terms &lt;1&gt;</h1><h2>A &amp; B</h2>')).toBe(true)
  expect(html.includes('<p>See <a href="/rules">rules</a><b>!</b></p><ul><li>one</li></ul>')).toBe(true)
  expect(html.includes("<th>What</th></tr><tr><td>&quot;x&quot;</td>")).toBe(true)
  expect(withPolicy("<html><body><p>app</p></body></html>", doc).includes("<p>app</p><noscript><article")).toBe(true)
  expect(withPolicy("nothing", doc)).toBe("nothing")
})

test("the line people agree to links to three pages, in both languages", () => {
  for (const words of [policyEn["pol.agree"], policyAr["pol.agree"]]) {
    const links = spansOf(words).flatMap((s) => (s.href ? [pageOfHref(s.href)] : []))
    expect(links).toEqual(["terms", "rules", "privacy"])
    expect(
      spansOf(words)
        .map((s) => s.text)
        .join(""),
    ).toBe(words.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"))
  }
  expect(parityIssues(policyEn, policyAr)).toEqual([])
})

test("the Privacy Policy names the way to Bots and AI companies as Settings does, in both languages", () => {
  for (const [lang, words, arrow] of [
    ["en", allEn, "→"],
    ["ar", allAr, "←"],
  ] as const) {
    const way = [words["set.safety"], words["set.privacy"], words["consent.settings"]].join(` ${arrow} `)
    expect(JSON.stringify(policyDoc("privacy", examplePolicies, lang)).includes(way)).toBe(true)
  }
})

// A server's policy as plain HTML, for readers that don't run the app (a store's crawler, a browser without JavaScript).
// Written into the page by routes/_middleware.ts.
import { type PolicyDoc, type PolicyPage, POLICY_PAGES, type PolicySpan } from "@nawah/contracts"
import { escapeHtml } from "./shareCard.ts"

/** `/privacy` → "privacy"; null for any other page. */
export const policyPageOf = (pathname: string): PolicyPage | null =>
  POLICY_PAGES.find((p) => pathname.replace(/\/$/, "") === `/${p}`) ?? null

const line = (spans: ReadonlyArray<PolicySpan>) =>
  spans
    .map(({ text, bold, href }) => {
      const words = bold ? `<b>${escapeHtml(text)}</b>` : escapeHtml(text)
      return href === undefined ? words : `<a href="${escapeHtml(href)}">${words}</a>`
    })
    .join("")

export const policyHtml = (doc: PolicyDoc): string => {
  const blocks = doc.blocks.map((b) => {
    switch (b.type) {
      case "heading":
        return `<h2>${escapeHtml(b.text)}</h2>`
      case "text":
        return `<p>${line(b.line)}</p>`
      case "list":
        return `<ul>${b.items.map((i) => `<li>${line(i)}</li>`).join("")}</ul>`
      case "table":
        return `<table><tr>${b.head.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr>${b.rows
          .map((r) => `<tr>${r.map((c) => `<td>${line(c)}</td>`).join("")}</tr>`)
          .join("")}</table>`
    }
  })
  return `<article lang="${doc.lang}" dir="${doc.lang === "ar" ? "rtl" : "ltr"}"><h1>${escapeHtml(doc.title)}</h1>${
    doc.effective === null ? "" : `<p>${escapeHtml(doc.effective)}</p>`
  }${blocks.join("")}</article>`
}

/** `html` with the policy at the end of its body, for whoever has no JavaScript. Unchanged without a </body>. */
export const withPolicy = (html: string, doc: PolicyDoc): string => {
  const end = html.search(/<\/body>/i)
  return end < 0 ? html : `${html.slice(0, end)}<noscript>${policyHtml(doc)}</noscript>${html.slice(end)}`
}

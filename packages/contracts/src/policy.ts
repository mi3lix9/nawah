import { Schema } from "effect"

// What a server says about itself and what people agree to (specs/policies/SPEC.md). The text is in ./policies.

/** The pages every server has, at `/<page>` in the app. */
export const PolicyPage = Schema.Literals(["privacy", "terms", "rules", "child-safety", "support"])
export type PolicyPage = typeof PolicyPage.Type
export const POLICY_PAGES = PolicyPage.literals

export const PolicyLang = Schema.Literals(["en", "ar"])
export type PolicyLang = typeof PolicyLang.Type

/** Some words of a line. `href`: a page of the app (`/terms`), or an https or mailto address. */
export const PolicySpan = Schema.Struct({
  text: Schema.String,
  bold: Schema.optionalKey(Schema.Boolean),
  href: Schema.optionalKey(Schema.String),
})
export type PolicySpan = typeof PolicySpan.Type
const Line = Schema.Array(PolicySpan)

export const PolicyBlock = Schema.Union([
  Schema.Struct({ type: Schema.Literal("heading"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("text"), line: Line }),
  Schema.Struct({ type: Schema.Literal("list"), items: Schema.Array(Line) }),
  Schema.Struct({
    type: Schema.Literal("table"),
    head: Schema.Array(Schema.String),
    rows: Schema.Array(Schema.Array(Line)),
  }),
])
export type PolicyBlock = typeof PolicyBlock.Type

/** `GET /api/policies/<page>?lang=`: one page, ready to draw. */
export const PolicyDoc = Schema.Struct({
  page: PolicyPage,
  lang: PolicyLang,
  title: Schema.String,
  /** "Effective: 1 January 2027", in the page's language. */
  effective: Schema.NullOr(Schema.String),
  blocks: Schema.Array(PolicyBlock),
})
export type PolicyDoc = typeof PolicyDoc.Type

/** A change of the policies that the server's owner announced (specs/policies/SPEC.md §6). */
export const PolicyNotice = Schema.Struct({
  /** The day it starts, `2027-01-31`; it begins at midnight UTC. */
  from: Schema.String,
  /** What changes, in one sentence. */
  en: Schema.String,
  /** The English one when the owner wrote no Arabic. */
  ar: Schema.String,
})
export type PolicyNotice = typeof PolicyNotice.Type

/** The notice while its day is still ahead. */
export const noticeAhead = (notice: PolicyNotice | null, now: number): PolicyNotice | null =>
  notice !== null && now < Date.parse(notice.from) ? notice : null

/** I agree to the Terms and the Community Rules, have read the Privacy Policy, and am 16 or older. */
export const PolicyAgreement = Schema.Struct({
  /** `ServerInfo.policiesVersion` as I saw it. */
  version: Schema.String.check(Schema.isMaxLength(40)),
  oldEnough: Schema.Literal(true),
})
export type PolicyAgreement = typeof PolicyAgreement.Type

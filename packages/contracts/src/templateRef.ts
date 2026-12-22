import { Schema } from "effect"

// Which template something is, wherever it comes from. Kept apart from botTemplate.ts, which needs bot.ts.

/** `owner/name` on GitHub. */
export const GithubRepository = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/),
)

/** A template shared on this server (`tp_…`). Its id can't be guessed: whoever has it may see the template. */
export const TemplateId = Schema.String.check(Schema.isMaxLength(64), Schema.isPattern(/^tp_[A-Za-z0-9_-]+$/)).pipe(
  Schema.brand("TemplateId"),
)
export type TemplateId = typeof TemplateId.Type

/**
 * A template, not one version of it: a digest beside it says which content is meant. A client that doesn't know a tag
 * can't read the payload, and `Bot.template` has one: a new place gets a new key, never a new tag here.
 */
export const TemplateRef = Schema.Union([
  /** One of Nawah's own, which come with the server. */
  Schema.TaggedStruct("nawah", { id: Schema.String.check(Schema.isMaxLength(64)) }),
  Schema.TaggedStruct("server", { id: TemplateId }),
  /** A folder of a public repository ("" for its root), in the public gallery or not. */
  Schema.TaggedStruct("github", {
    repository: GithubRepository,
    path: Schema.String.check(Schema.isMaxLength(300)),
  }),
  /** A file somebody sent. Only whoever imported it can use it, for a day. */
  Schema.TaggedStruct("file", {}),
])
export type TemplateRef = typeof TemplateRef.Type

/** What the gallery's blocklist matched. */
export const TemplateBlock = Schema.Literals(["owner", "repository", "digest"])
export type TemplateBlock = typeof TemplateBlock.Type

/** Where a Bot was made from, for its owner. */
export const BotTemplateInfo = Schema.Struct({
  ref: TemplateRef,
  /** The template's name when it was used. */
  name: Schema.String,
  /** A server template's version; null for the others. */
  version: Schema.NullOr(Schema.Int),
  /** A GitHub template's commit; null for the others. */
  commit: Schema.NullOr(Schema.String),
  digest: Schema.String,
  /** The skills the Bot has from it. With any, it stays in its own folder. */
  skills: Schema.Array(Schema.String),
  /** Set when the template was taken down since: warn the owner. The Bot itself goes on working. */
  blocked: Schema.NullOr(TemplateBlock),
})
export type BotTemplateInfo = typeof BotTemplateInfo.Type

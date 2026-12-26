import { Schema } from "effect"

const unit = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 }))

/**
 * A character drawn for a Bot: one filled path and where its two eyes sit, in a 0 0 100 100 box (Open Bot Avatar's
 * definition, version 1). Only the shape is checked here; the server runs the library's own check before it keeps one.
 */
export const AvatarDefinition = Schema.Struct({
  version: Schema.Literal(1),
  id: Schema.String.check(Schema.isPattern(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/)),
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
  body: Schema.Struct({
    path: Schema.String.check(Schema.isMaxLength(6000), Schema.isPattern(/^[MLHVCSQTAZmlhvcsqtazeE0-9\s,.+-]+$/)),
  }),
  eyes: Schema.Struct({
    x: unit,
    y: unit,
    spacing: unit,
    scale: Schema.Number.check(Schema.isBetween({ minimum: 0.6, maximum: 1.8 })),
  }),
})
export type AvatarDefinition = typeof AvatarDefinition.Type

export const AvatarColor = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/))

/** What a Bot looks like instead of a photo. It is shown over the photo, which stays kept under it. */
export const BotAvatar = Schema.Struct({ definition: AvatarDefinition, color: AvatarColor })
export type BotAvatar = typeof BotAvatar.Type

/** The colors offered; a Bot may use any other. */
export const AVATAR_COLORS = [
  "#f2384b",
  "#ff6a1a",
  "#f8a01c",
  "#1fbf68",
  "#14b3a5",
  "#1f7cf2",
  "#8b5cf6",
  "#ec4899",
  "#a8693f",
  "#7a7a7a",
  "#f4f4f4",
] as const

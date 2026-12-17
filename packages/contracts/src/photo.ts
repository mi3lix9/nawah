import { Schema } from "effect"

/** A Group, person or Bot photo: a square image the client has already cropped and resized (512 px). */
export const PhotoContentType = Schema.Literals(["image/jpeg", "image/png", "image/webp"])
export type PhotoContentType = typeof PhotoContentType.Type
export const MAX_PHOTO_BYTES = 512 * 1024
/** Base64 of at most MAX_PHOTO_BYTES bytes. */
export const PhotoData = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(Math.ceil(MAX_PHOTO_BYTES / 3) * 4),
)
export const Photo = Schema.Struct({ contentType: PhotoContentType, data: PhotoData })
export type Photo = typeof Photo.Type

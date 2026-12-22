import { findPageImages } from "@nawah/contracts"
import { Effect } from "effect"
import type { MediaService } from "./MediaService.ts"

/** The most different images one page gets. */
export const MAX_PAGE_IMAGES = 30
/** All of a page's images together: a phone holds them in memory, as base64, inside the page. */
export const MAX_PAGE_IMAGE_BYTES = 6 * 1024 * 1024
export const PAGE_IMAGES_TIMEOUT_MS = 15_000
/** How long after posting a page without its images reads as "still fetching" (then the server must have restarted). */
export const PAGE_IMAGES_PENDING_MS = PAGE_IMAGES_TIMEOUT_MS + 5000
const CONCURRENCY = 6

/** An image of a page as `messages.page_images` keeps it. */
export interface StoredPageImage {
  readonly url: string
  readonly mediaId: string
}

/** The first MAX_PAGE_IMAGES different image URLs in a page's source. */
export const pageImageUrls = (source: string): Array<string> =>
  [...new Set(findPageImages(source).map((i) => i.url))].slice(0, MAX_PAGE_IMAGES)

/**
 * Fetches a page's images through the remote-image proxy. Never fails: an image that can't be fetched, comes after the
 * time limit or doesn't fit in what is left of the byte limit is left out.
 */
export const fetchPageImages = Effect.fn("fetchPageImages")(function* (
  media: MediaService["Service"],
  memberId: string,
  urls: ReadonlyArray<string>,
) {
  const kept = new Map<string, string>()
  let left = MAX_PAGE_IMAGE_BYTES
  yield* Effect.forEach(
    urls,
    (url) =>
      Effect.suspend(() => (left <= 0 ? Effect.succeed(null) : media.pageImage(memberId, url, left))).pipe(
        Effect.map((image) => {
          if (image === null || image.size > left) return
          left -= image.size
          kept.set(url, image.id)
        }),
        Effect.ignoreCause,
      ),
    { concurrency: CONCURRENCY, discard: true },
  ).pipe(Effect.timeoutOption(PAGE_IMAGES_TIMEOUT_MS))
  return urls.flatMap((url): Array<StoredPageImage> => (kept.has(url) ? [{ url, mediaId: kept.get(url)! }] : []))
})

# Deleted means deleted

What a person deletes leaves the server: the row, and the file behind it. Asked for before the app goes to Google Play and the App Store (2026-12-30). Account deletion ([`account-deletion`](../account-deletion/SPEC.md)) builds on §5; files stored before this change that carry a location are not cleaned.

## 1. Files

A file lives in the media store, with one row in `media`. It is in use while any of these names it:

| Use | Where |
|---|---|
| A message that isn't deleted, forwards and a Bot page's images too | `message_media` |
| A Story | `stories.media_id` |
| A link preview's image | `link_previews.image_media_id` |
| A sticker's picture or sound, a deleted sticker's too: messages still show it | `stickers.media_id`, `sound_media_id` |
| What a Bot asks to send, while its Approval is open | `approvals.action` |

`unusedMedia` (`apps/server/src/media/trash.ts`) is the one place that knows this list. A new column that names a file goes there.

Not in `media`: photos of people, Bots, Groups and Channels (the PhotoStore, one key each, overwritten and removed with their owner), wallpapers (on the device), summaries (text only), Bot templates (their photo is inside the package).

Every delete takes the files off the messages and trashes those nothing uses, in its own transaction: a message, one item of an album, a Thread's replies, a Room, a Channel, a Bot's chats, a deleted Group after its 30 days, messages past `NAWAH_KEEP_MESSAGES_DAYS`, a Story. The row goes at once, so nobody can open the file; the stored bytes go in the next hourly round (`media_trash`, `emptyTrash`), and one that the store fails to delete is tried again every hour.

Locks are always taken in this order: conversation, messages, files. A send holds the files it uses until it commits, so a delete at the same moment either sees the new use or makes the send answer NotFound.

## 2. The sweep

`MediaSweeper`, once an hour on one runner: files nothing uses, uploaded (a web image: fetched) more than 24 hours ago. That is uploads never sent, and what was left behind before this change.

- It walks `media` by age in pages of 1,000, one short statement each. After a page only its unused files are locked, and checked again under the lock.
- An hourly round goes on where the last one ended, so it reads only the files that turned 24 hours old since. Once a day, and when the server starts, it walks the whole table.
- Deleting a message used to keep its `message_media` rows, which count as a use. The migration removes them, so the first walk takes those files.
- Clients upload again on every try, so nobody waits longer than 24 hours between an upload and its send.

## 3. Stories

`StoryPruner`, once an hour: an expired Story that isn't kept on the profile goes 30 days after it expired, a deleted one an hour after it was deleted (so that no request is still using it). Its viewers, reactions and file go with it. A Group's Stories follow the same rule. Channels have no Stories.

- A kept Story stays until it is deleted or taken off the profile. Taken off more than 30 days after it expired, it goes in the next round.
- The archive therefore shows the last 30 days and the kept ones.
- A reply or reaction that quotes a Story keeps its text or emoji, and says "This Story has ended", as it does from the moment the Story expires. `messages.story_id` stays, without a foreign key; whose Story it was is read from the Chat, as only a person's Story can be answered.

## 4. Hidden location

A photo or video loses, at upload, what isn't the picture. No pixel, frame or sound is encoded again.

| Upload | Removed | Kept |
|---|---|---|
| JPEG | EXIF, XMP, IPTC, comments, thumbnails, whatever follows the picture (a motion photo's clip, an HDR gain map) | the picture, its colour profile, which way is up |
| PNG, animated too | EXIF, text, times, unknown parts, whatever follows | the same |
| WebP, animated too | EXIF, XMP, unknown parts | the same |
| MP4, MOV, 3GP | `udta`, `meta` and `uuid` boxes (place, camera, titles), when it was taken, timed metadata tracks (GPS of action cameras) | picture, sound, subtitles, rotation |

Photos of people, Bots, Groups and Channels are cleaned the same way.

- **A File stays byte for byte**, with everything in it: whatever is sent as a File, and photos sent together with other files, which go as Files.
- **HEIC, AVIF, TIFF and other images the server can't check** are only ever stored as Files, so they stay as they are. The app's Gallery refuses them.
- **GIF, WebM and audio** are stored as they are: cameras don't write a place into them.
- **A photo or video that can't be read** (broken, or not what it says) is stored as it came, and the server logs a warning without its name. Refusing it would lose pictures that other apps still show.
- Fragmented MP4 (a live recording) keeps its timed metadata tracks: without them its parts can't be played.
- Images the server fetches from the web are public already and are kept as they are.

The photo cleaner is `cleanPhoto` in `packages/templates`, which Bot templates use in its strict form; `cleanVideo` is in `apps/server/src/media`.

## 5. For account deletion

`eraseFilesOf(memberId)` (`apps/server/src/media/erase.ts`), in short transactions of its own: takes the files off every message that member wrote, erases their Stories, and trashes every upload of theirs that nothing else uses. A file somebody else still uses stays, without its uploader. The caller empties the messages first, and removes the profile photo (`accountPhotoKey`).

## 6. Left as it is

- A deleted sticker keeps its file, since sent messages show it.
- Link previews (a public page's title and image) stay in their cache.

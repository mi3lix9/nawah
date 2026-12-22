# Stickers and the emoji panel

Contract: `packages/contracts/src/sticker.ts`, the `stickers.*` RPCs, `Message.stickers`, `Reaction.sticker`, `StickersChanged`, permission `ManageStickers`.

## Decisions (owner, 2026-12-22)

- **One thing: a sticker.** There are no custom emoji. A sticker is sent big on its own, put inside text, or used as a reaction.
- **No Bot needed.** Packs are made in Settings › Stickers & emoji, or from any photo, GIF or short video with "Add to stickers".
- **Tap a sticker** in a chat to open its pack sheet, which has three actions: **Add pack**, **Save sticker** (single sticker in Saved stickers), and **Add to my pack** (copies it into one or more packs I can edit).
- **"Add to my pack" copies** the sticker, so it stays when the original pack is deleted. Sticker files are never deleted while referenced.
- **Sound stickers:** up to 5 s of sound. The sound plays only when someone taps a big sticker; never in text or reactions, never by itself.
- **Animation:** big stickers loop. Small stickers in text and reactions play once, then again on hover or tap.
- **Limits:** 120 stickers per pack, 50 packs per person (made + added), 200 saved stickers, 3 emoji tags per sticker, 2 MB per file, 512 KB per sound.
- **Packs:** mine, or a Group's (managed with the ManageStickers permission, Group settings › Stickers). Share: "private" (only owner/Group uses the whole pack; anyone can still save or copy a single sticker they see) or "link" (anyone can add).
- **No paywall:** every sticker works in every Chat, Group, reaction.
- **Apple emoji: skipped for now.** Emoji use the device's own font.

## Stickers in a message

- The body holds each sticker's fallback emoji (`tags[0]`); `stickers` spans point at them, like mentions. Older clients show the emoji.
- A body that is exactly one sticker shows big (message "sticker only"): no bubble, sound badge if it has sound.
- Composer: the draft holds `:name:` tokens (Discord style). Picking a sticker with an empty draft sends it big at once; with text, it inserts `:name:` at the caret. Long-press offers "Send big" / "Put in text". At send, `:name:` tokens that match my library (picked ones first) become fallback emoji + spans. Typing `:na` suggests stickers; typing an emoji suggests stickers tagged with it (setting "Suggest stickers by emoji").
- Reaction: `messages.react` with `stickerId`; the stored key is the sticker id, `emoji` is the fallback.

## Media

- Sticker files and sounds upload with `POST /api/media`, then `stickers.add`. Server checks type (STICKER_TYPES / STICKER_SOUND_TYPES), size and sound length.
- Sticker media is readable by any signed-in account on the server.
- No server-side transcoding in v1; the client crops/trims before upload when it can.

## Emoji panel

- Full Unicode emoji set (emojibase data, MIT), one virtualized list you scroll through, sticky category headers, bottom bar that follows the scroll and jumps on tap, Recent first.
- Long-press (or right-click) for skin tone; the tone chosen is remembered per emoji.
- Search by name/keywords across all emoji.
- Tabs: Emoji | Stickers. The same panel serves "More reactions" (Stickers tab then reacts with a sticker).

## Keeping apps in step

- `stickers.changes` is a stream of its own that says only "changed"; the app then asks `stickers.library`, one request at a time. Clients from before stickers never ask for the stream, so they never get something they can't read.
- Whoever made a change hears at once. Others who have the pack hear when it has been quiet for 2 s (10 s at most), once for a whole upload.
- An edit from a client that doesn't send `stickers` keeps the ones whose emoji is surely still in the text.

## Known limits

- On clients from before stickers, a sticker reaction shows as a second chip with the same emoji, and tapping it toggles the plain emoji.
- Video and Lottie stickers show their emoji on Android and iOS.
- GIFs can't be cropped or trimmed.
- Someone on a client from before stickers who deletes a sticker's emoji and types the same one elsewhere in the same edit gets the sticker there: the text alone can't tell that from moving it.

# Rich messages

Messages that carry more than text, like Telegram's, for people and Bots. The work ships as three stacked PRs:

| PR | Scope |
|---|---|
| 1 · Content | Photo and video albums, files, audio, voice, location, contact, poll and to-do list. Upload, media serving, the remote-image proxy and the attach menu on every client. |
| 2 · Bot blocks | Buttons, card carousels and forms that Bots send. A tap or submit becomes the person's reply and starts a new Bot turn. |
| 3 · Artifacts | Versioned code, Markdown, HTML and SVG artifacts from Bots, opened in a side panel (full screen on a phone). |

Out of scope: stickers, GIFs, live location, scheduled or silent messages, video notes, poll quizzes, adding to-do items after sending, and Bots seeing images (beyond a text summary).

The contract is `packages/contracts/src/content.ts`, together with the `messages.send`, `media.ticket`, `polls.*` and `todos.*` RPCs in `rpc.ts`.

## PR 1 · Content

### Model

- `Message.content: Content | null`. `body` is the caption, and can be `""` only when there is content. `messages.send` takes `content: NewContent`; it is Invalid when the body is empty and there is no content.
- `messages.edit` changes only the caption. Delete clears both `body` and `content`, and removes the poll votes and to-do marks. Forwarding copies the content: the same media ids, and a poll or to-do list is copied with no votes or marks.
- A reply excerpt, Home preview and Bot prompt of a content message all use `contentSummary(content, body)` from `@nawah/contracts`. Client and server share that one function. Examples: `📷 Photo`, `📷 3 photos`, `🎬 Video`, `📎 report.pdf`, `📎 2 files`, `🎤 Voice message (0:12)`, `🎵 song.mp3`, `🎵 2 audio files`, `📍 Location`, `👤 Name`, `📊 Question`, `☑️ Title`. When there is a caption, it follows the summary.
- A Bot's turn prompt shows each content message as that one-line summary. A Bot sends content with the `messages_send` MCP tool, which already maps `content`. It also votes in polls, closes them and marks to-do items with `polls_vote`, `polls_close` and `todos_mark`, under the same rules as people.
- A Bot's `media_upload` tool reads only files inside its T3 thread's working folder (realpath-checked), and only during a running Nawah turn.

### Media

- `POST /api/media` takes `Authorization: Bearer <session token>`, or a connector's Bot credentials (the same ones `/api/mcp` takes). The body is the raw bytes, up to `MAX_MEDIA_BYTES`. The `Content-Type` header gives the type, and `X-Nawah-Media` carries `MediaUpload` as JSON. The answer is `Media` (201).
  - The server sniffs the type of images (jpeg, png, webp, gif). Bytes that don't match the declared image type get 400.
  - A missing `kind` is chosen as: `image/*` → image, `video/*` → video, `audio/*` → audio, anything else → file.
  - Each person can upload 30 files a minute; going over gets 429.
- `GET /api/media/:id?ticket=…` serves the bytes. The ticket comes from `media.ticket` and belongs to one session, for 1 hour. Access is given only to the uploader and to people who take part in a conversation that has an undeleted message using that media; everyone else gets 404, never 403. It answers HTTP `Range` requests (206), so video and audio can seek.
  - **Safety:** `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.
  - **Inline types:** only image jpeg, png, webp and gif, video mp4 and webm, and audio mpeg, mp4, ogg, webm and wav are served inline. Everything else (html, svg, pdf, …) is served as `application/octet-stream` with `Content-Disposition: attachment`.
- **Storage:** the S3 bucket when `S3_*` is set, under the `media/` key prefix. Without it, a local directory, `MEDIA_DIR` (default `.data/media`), so dev and self-hosted servers work with no S3.
- **Remote images:** `MediaRef` `url` is fetched once, at send time. This "proxy" keeps the image, so viewers never contact the source. Rules:
  - https only.
  - Every resolved address is checked, and loopback, private, link-local, CGNAT (carrier-grade NAT, network address translation) and metadata addresses are refused (this blocks SSRF, server-side request forgery). At most 3 redirects, each checked again.
  - A 10 s timeout and a 10 MB limit, and only sniffed image types.
  - The same URL is cached as one media row (by URL hash) for 24 h.
  - Any failure gets Invalid naming the URL.
- **Remote images in a Bot's page (`bot-html`):** the page itself never loads one. Its CSP keeps `img-src data: blob:`, because an image URL a script can pick is a way to send data out. Instead:
  - When the page is posted, the server finds the image URLs written in its source (`findPageImages`): `<img>` `src` and `srcset`, video `poster`, SVG `<image>`, CSS `url()`, and quoted https URLs in scripts whose path ends in jpg, jpeg, png, webp or gif. It fetches them under the rules above. A URL a script puts together at run time is not found and stays blocked.
  - Limits: 30 different images, 6 MB and 15 s per page, 6 at a time, and 90 images a minute per Bot (apart from its 30 uploads).
  - The page is posted at once with `pageImages: null`; its images follow in the background as `pageImages: [{ url, media }]`. An image that fails or passes a limit is left out, and the page never fails because of one.
  - Only people who can read the message can read its images (`message_media`), like any other media.
  - The app downloads them with its own media ticket and writes them into the source as `data:` URIs before it makes the sandboxed page. The ticket never goes into the page.
- Albums hold 1–`MAX_ALBUM` items. Images and videos can be mixed. Files go only with files. A voice message is a single item.

### Poll and to-do list

- Votes are stored per member, and `polls.vote` replaces my votes. `Content.poll.mine` is the reader's own votes, so a poll message is published once **per participant**, each with their own `mine`. In an anonymous poll `memberIds` is always `[]`, in lists and events alike.
- `todos.mark` is allowed for the author, or anyone when `othersCanMark`. Marking again is a no-op.
- Both are refused for people who aren't participants (NotFound), and on deleted messages.

### Clients

| Client | Attach UI |
|---|---|
| Mobile (`apps/mobile`, and `apps/one` on Android) | Telegram's attach sheet, from `design-refs/telegram-attach-*.png`. A bottom sheet that drags to full screen. The first tile is the camera, then a 3-column grid of recent photos and videos (videos show their length) with select circles and a send bar. Tabs scroll sideways: Gallery, File, Location, Poll, To-do list, Contact, Audio. |
| Web (`apps/web`, and `apps/one` on desktop) | The same menu as a popover from a paperclip in the composer, with the same tabs; Gallery opens the file picker. Files can be dropped onto the conversation or pasted, and every client shows a preview before sending. |
| All | Voice: hold the mic button in an empty composer to record; slide away to cancel. |

How each kind looks in the chat:

| Kind | Rendering |
|---|---|
| Album | A Telegram grid (1–10 tiles, mosaic). A tap opens a full-screen viewer with swipe, zoom on images and a video player. |
| File | A row with an icon, name, size and download. |
| Voice | Play/pause, waveform and duration. |
| Audio | Play/pause, name and duration. |
| Location | A static map tile with a pin, title and address. A tap opens the platform's map app or a maps URL. The map tile is drawn locally (a styled placeholder and coordinates, no third-party tile server). |
| Contact | Avatar initials, name and phone/email. For a member: Message and their profile. There is no Add, because Nawah has no contacts list. |
| Poll | The question, then options with radio or checkboxes. After voting: bars with % and counts, voter faces when not anonymous, and Retract. The author also gets Close. |
| To-do | The title, a checklist with who marked each item, and "3 of 5 done". |

## PR 2 · Bot blocks

`NewContent` gets `blocks: { blocks: NewBlock[1..5], once }`, which only Bots may send (people get Forbidden). Block kinds:

- **buttons**: a grid of up to 12. A button with `url` opens the link after a confirm and posts nothing.
- **cards**: a horizontal snap carousel of up to 10 cards, each with an image (`MediaRef`, fetched through the proxy), title, subtitle and up to 3 buttons.
- **form**: up to 12 fields (text, textarea, number, date, select, checkbox) and a submit button.

`messages.act { messageId, actionId, values, clientId }` answers with the person's reply `Message`:

- The reply is a text message by the person, with `replyTo` set to the block message and a body of the button label, or `"<form title>: field: value, …"`. It carries `action: ActionTaken`.
- `clientId` makes it idempotent. In a `once` block only the first action wins, and later ones get Conflict. When two taps race, exactly one reply and one turn are made.
- The block's Bot is woken even in a Group where nobody mentioned it, and the turn prompt includes the action as JSON.
- Readers get `blocks.mine` and `locked`, so this is also published per participant.

## PR 3 · Artifacts

- `artifacts.upsert { conversationId, threadRootId, artifactId|null, title, type, language, content ≤ 512 000 }` is for Bots only.
  - It creates version 1, or adds the next version, and posts a message with `content: artifact { artifactId, version, … }`.
  - `artifacts.get { artifactId, version|null }` and `artifacts.versions { artifactId }` are open to participants of its conversation.
  - All three are MCP tools.
- The client shows a card in the chat. A tap opens the side panel (full screen on a phone) with a version switcher (v1 … vN) and copy/download.
  - code: monospaced text with line numbers.
  - markdown: the app's markdown renderer.
  - html and svg: inside the bot-html sandbox, unchanged (no network, plus the leave guard).

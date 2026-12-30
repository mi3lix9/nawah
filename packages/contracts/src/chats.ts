import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Conversation, ConversationMembers } from "./conversation.ts"
import { ApiError } from "./errors.ts"
import { ChatRef, NotifyLevel } from "./folders.ts"
import { MemberId, Millis, MessageId, PersonId } from "./ids.ts"
import { Message } from "./message.ts"
import { MAX_CONTACTS, PrivacyKey, PrivacyRule, PrivacySettings } from "./permissions.ts"
import { ContactName, DisplayName, PersonWithStatus } from "./person.ts"
import { FilterText, FilterWord } from "./wordFilter.ts"

// Contacts, privacy and blocks, search in every chat, notification levels and my personal invite link. An RPC group of its own on the same socket,
// like PushRpcs: NawahRpcs is at TypeScript's depth limit. A server from before it doesn't know these calls.

// ---- search ---------------------------------------------------------------------------------------------

/** Where a page of `messages.searchAll` stops: its last message. */
export const SearchCursor = Schema.Struct({ createdAt: Millis, id: MessageId })
export type SearchCursor = typeof SearchCursor.Type

export const SearchHit = Schema.Struct({
  message: Message,
  conversation: Conversation,
  /** The Room's or Channel's name; null in a Chat or Bot Chat. */
  title: Schema.NullOr(Schema.String),
  /** The Group's name; null outside a Room. */
  groupName: Schema.NullOr(Schema.String),
  /** The other person or the Bot of a Chat or Bot Chat (find them in the page's `members`); null elsewhere. */
  withId: Schema.NullOr(MemberId),
})
export type SearchHit = typeof SearchHit.Type

export const SearchPage = Schema.Struct({
  /** Newest first. */
  hits: Schema.Array(SearchHit),
  /** Who wrote the hits, and who the Chats and Bot Chats among them are with, as I may see them. */
  members: ConversationMembers,
  /** Pass it as `before` for the next page; null: there is no more. */
  next: Schema.NullOr(SearchCursor),
})
export type SearchPage = typeof SearchPage.Type

// ---- my personal invite link ----------------------------------------------------------------------------

/** The web path of a personal invite link: `<server>/u/<code>`. */
export const personInvitePath = (code: string): string => `/u/${encodeURIComponent(code)}`

/** What someone signed in sees before they open the Chat. Signed out: `GET /api/og?path=/u/<code>` (`PageMeta`). */
export const PersonInvitePreview = Schema.Struct({
  personId: PersonId,
  displayName: DisplayName,
  avatarColor: Schema.String,
  /** Null too when they don't let me see their photo. Load it with `accounts.photo`. */
  photoUpdatedAt: Schema.NullOr(Millis),
  /** The link is my own. */
  mine: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type PersonInvitePreview = typeof PersonInvitePreview.Type

const InviteCode = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))

const rpc = <const Tag extends string, const P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: ApiError })

const Limit = Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 100 }))

export const ChatRpcs = RpcGroup.make(
  // contacts (one-way: adding someone doesn't tell them and doesn't add me to theirs)
  /** My Contacts by the name I see them under, optionally narrowed by `query` (name or handle). Each has `person.contact` set. */
  rpc(
    "contacts.list",
    {
      query: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(60))),
      offset: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: MAX_CONTACTS })),
      limit: Limit,
    },
    Schema.Array(PersonWithStatus),
  ),
  /** Adds someone (again is fine: a given `name` replaces the old one). Invalid for myself, NotFound for an unknown person or one who blocked me. If they use a "My contacts" rule of mine, their app hears what they may now see of me. */
  rpc("contacts.add", { personId: PersonId, name: Schema.optionalKey(Schema.NullOr(ContactName)) }, PersonWithStatus),
  rpc("contacts.remove", { personId: PersonId }, Schema.Void),
  /** NotFound when they aren't in my Contacts; null clears my name for them. */
  rpc("contacts.rename", { personId: PersonId, name: Schema.NullOr(ContactName) }, PersonWithStatus),

  // privacy and blocking
  rpc("privacy.get", {}, PrivacySettings),
  /** Replaces one rule (the lists lose duplicates, myself, and people in `deny` from `allow`). Invalid for an unknown person in a list. Returns all my settings. */
  rpc("privacy.set", { key: PrivacyKey, rule: PrivacyRule }, PrivacySettings),
  /** Off: my reads show to no one and I see no one's reads (their checks stay "delivered"). Unread counts don't change. */
  rpc("privacy.setReadReceipts", { on: Schema.Boolean }, PrivacySettings),
  /** The people I blocked, newest first. */
  rpc(
    "blocks.list",
    { offset: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)), limit: Limit },
    Schema.Array(PersonWithStatus),
  ),
  /** Idempotent. Invalid for myself. */
  rpc("blocks.add", { personId: PersonId }, Schema.Void),
  rpc("blocks.remove", { personId: PersonId }, Schema.Void),

  // Here for TypeScript's depth limit on the bigger groups. The server owner's own words and links for the filter; Forbidden for anyone else (specs/safety/FILTER-AND-BLOCK.md).
  /** Newest first. */
  rpc("filter.list", {}, Schema.Array(FilterWord)),
  /** One that is there already answers the one there. */
  rpc("filter.add", { text: FilterText }, FilterWord),
  rpc("filter.remove", { id: Schema.String }, Schema.Void),
  /**
   * `messages.search` in every chat of mine at once, thread replies too, newest first: my Chats, Bot Chats and the
   * Rooms I can see, the Channels I subscribe to and those linked into my Groups (only the topics I may read). A public
   * Channel I'm not in isn't searched. At most 50 a page; `before` is the last page's `next`, with the same `query`.
   * Matches as `searchText` compares, as `messages.search` does. RateLimited past 60 a minute.
   */
  rpc(
    "messages.searchAll",
    {
      query: Schema.String.check(Schema.isMinLength(2), Schema.isMaxLength(100)),
      before: Schema.optionalKey(Schema.NullOr(SearchCursor)),
      limit: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 100 })),
    },
    SearchPage,
  ),
  /**
   * How much a Chat, Bot Chat, Group or Room tells me (see NotifyLevel for notifications and badges). Null takes my
   * choice away: a Room follows its Group again, anything else is `all`. Invalid for a chat that isn't mine, and for a
   * Channel (`channels.mute`). Pushes HomeRowUpserted to my sessions: the Group's row for a Room.
   */
  rpc("chats.setLevel", { chat: ChatRef, level: Schema.NullOr(NotifyLevel) }, Schema.Void),
  /** The code of my personal invite link (`personInvitePath`), made on first call. It doesn't expire. */
  rpc("people.inviteCode", {}, Schema.String),
  /** A new code; the old link stops working at once. Chats it opened stay. RateLimited past 10 an hour. */
  rpc("people.resetInvite", {}, Schema.String),
  /**
   * Whose link it is. NotFound for a dead link, and the same when either of us blocked the other. That holds for this
   * call and `people.openInvite`; the public card of the link doesn't know who looks and shows the name to anyone who
   * has it. RateLimited past 30 a minute, together with `people.openInvite`.
   */
  rpc("people.previewInvite", { code: InviteCode }, PersonInvitePreview),
  /**
   * Opens my Chat with them, or starts one: their link is their permission, whatever "Who can message me" says. NotFound
   * as `people.previewInvite`; Invalid for my own link.
   */
  rpc("people.openInvite", { code: InviteCode }, Conversation),
)

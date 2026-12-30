import { ChatRpcs, type ConversationId, type MediaId, type MessageId, type SharedKind } from "@nawah/contracts"
import { Effect } from "effect"
import { WordFilter } from "../safety/WordFilter.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { ChatRequests } from "../conversations/ChatRequests.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { FolderService } from "../folders/FolderService.ts"
import { HideService } from "../messages/HideService.ts"
import { MessageSearch } from "../messages/MessageSearch.ts"
import { MessageService } from "../messages/MessageService.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { PersonInvites } from "../people/PersonInvites.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { SummaryChanges } from "../summaries/SummaryChanges.ts"

/** The ChatRpcs handlers of one socket. */
export const chatHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const search = yield* MessageSearch
  const folders = yield* FolderService
  const invites = yield* PersonInvites
  const filter = yield* WordFilter
  const contacts = yield* ContactsService
  const privacySettings = yield* PrivacySettingsService
  const blocks = yield* BlocksService
  const requests = yield* ChatRequests
  const conversations = yield* ConversationService
  return ChatRpcs.of({
    "contacts.list": ({ query, offset, limit }) => contacts.list(me, query, offset, limit),
    // Someone I add doesn't have to wait for me to accept their Chat too.
    "contacts.add": ({ personId, name }) =>
      contacts.add(me, personId, name).pipe(Effect.tap(() => conversations.acceptFrom(me, personId))),
    "contacts.remove": ({ personId }) => contacts.remove(me, personId),
    "contacts.rename": ({ personId, name }) => contacts.rename(me, personId, name),
    "privacy.get": () => privacySettings.get(me),
    "privacy.set": ({ key, rule }) => privacySettings.set(me, key, rule),
    "privacy.setReadReceipts": ({ on }) => privacySettings.setReadReceipts(me, on),
    "blocks.list": ({ offset, limit }) => blocks.list(me, offset, limit),
    "blocks.add": ({ personId }) => blocks.add(me, personId).pipe(Effect.andThen(requests.deleteFrom(me, personId))),
    "blocks.remove": ({ personId }) => blocks.remove(me, personId),
    "filter.list": () => filter.list(me),
    "filter.add": ({ text }) => filter.add(me, text),
    "filter.remove": ({ id }) => filter.remove(me, id),
    "messages.searchAll": ({ query, before, limit }) => search.searchAll(me, query, before ?? null, limit),
    "chats.setLevel": ({ chat, level }) => folders.setLevel(me, chat, level),
    "people.inviteCode": () => invites.code(me),
    "people.resetInvite": () => invites.reset(me),
    "people.previewInvite": ({ code }) => invites.preview(me, code),
    "people.openInvite": ({ code }) => invites.open(me, code),
  })
})

/** Messages and Chat requests that came after NawahRpcs was full (contracts: `AgentRpcs`). */
export const messageHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const messages = yield* MessageService
  const hides = yield* HideService
  const conversations = yield* ConversationService
  const requests = yield* ChatRequests
  /** What summaries said about a message goes with it. */
  const forget = (yield* SummaryChanges).drain.pipe(Effect.ignoreCause)
  return {
    "messages.hide": (p: { readonly messageIds: ReadonlyArray<MessageId> }) =>
      hides.hide(me, p.messageIds).pipe(Effect.tap(forget)),
    "messages.deleteItem": (p: { readonly messageId: MessageId; readonly mediaId: MediaId }) =>
      messages.deleteItem(me, p.messageId, p.mediaId).pipe(Effect.tap(forget)),
    "messages.shared": (p: {
      readonly conversationId: ConversationId
      readonly kind: SharedKind
      readonly beforeSeq: number | null
      readonly limit: number
    }) => messages.shared(me, p.conversationId, p.kind, p.beforeSeq, p.limit),
    "chats.acceptRequest": (p: { readonly conversationId: ConversationId }) =>
      conversations.acceptRequest(me, p.conversationId),
    "chats.deleteRequest": (p: { readonly conversationId: ConversationId }) => requests.delete(me, p.conversationId),
  }
})

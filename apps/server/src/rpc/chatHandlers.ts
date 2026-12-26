import { ChatRpcs } from "@nawah/contracts"
import { Effect } from "effect"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { FolderService } from "../folders/FolderService.ts"
import { MessageSearch } from "../messages/MessageSearch.ts"
import { PersonInvites } from "../people/PersonInvites.ts"

/** The ChatRpcs handlers of one socket. */
export const chatHandlers = Effect.gen(function* () {
  const { personId: me } = yield* CurrentPerson
  const search = yield* MessageSearch
  const folders = yield* FolderService
  const invites = yield* PersonInvites
  return ChatRpcs.of({
    "messages.searchAll": ({ query, before, limit }) => search.searchAll(me, query, before ?? null, limit),
    "chats.setLevel": ({ chat, level }) => folders.setLevel(me, chat, level),
    "people.inviteCode": () => invites.code(me),
    "people.resetInvite": () => invites.reset(me),
    "people.previewInvite": ({ code }) => invites.preview(me, code),
    "people.openInvite": ({ code }) => invites.open(me, code),
  })
})

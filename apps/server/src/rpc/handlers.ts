import {
  Invalid,
  NawahRpcs,
  NotFound,
  type BotId,
  type ConversationId,
  type GroupId,
  type PersonId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { ChannelService } from "../channels/ChannelService.ts"
import { AuthService } from "../auth/AuthService.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { dieCluster } from "../cluster.ts"
import { Conversation } from "../conversations/Conversation.ts"
import { ChatRequests } from "../conversations/ChatRequests.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { FolderService } from "../folders/FolderService.ts"
import { BanService } from "../groups/BanService.ts"
import { GroupDeletion } from "../groups/GroupDeletion.ts"
import { GroupInvites } from "../groups/GroupInvites.ts"
import { GroupPeople } from "../groups/GroupPeople.ts"
import { GroupService } from "../groups/GroupService.ts"
import { OverwriteService } from "../groups/OverwriteService.ts"
import { GroupNotices } from "../groups/GroupNotices.ts"
import { RoleService } from "../groups/RoleService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { MediaService } from "../media/MediaService.ts"
import { LinkPreviews } from "../links/LinkPreviews.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PinService } from "../messages/PinService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { asMember } from "../util.ts"
import { AccountPhotos } from "../people/AccountPhotos.ts"
import { BlocksService } from "../people/BlocksService.ts"
import { ContactsService } from "../people/ContactsService.ts"
import { PrivacySettingsService } from "../people/PrivacySettingsService.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { ProfileService } from "../people/ProfileService.ts"
import { Presence } from "../presence/Presence.ts"
import { StatusRulesService } from "../status-rules/StatusRulesService.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { StoryService } from "../stories/StoryService.ts"
import { SummaryChanges } from "../summaries/SummaryChanges.ts"
import { Policies } from "../policies/Policies.ts"
import { makeSettleBots } from "../bots/settle.ts"
import { botHandlers } from "./botHandlers.ts"

const MAX_HEARTBEAT_CLIENTS = 8

/** The handlers of one socket: they run as the `CurrentPerson` its ticket named. */
export const handlers = Effect.gen(function* () {
  const { personId: me, sessionId } = yield* CurrentPerson
  const auth = yield* AuthService
  const profile = yield* ProfileService
  const people = yield* PeopleService
  const photos = yield* AccountPhotos
  const contacts = yield* ContactsService
  const privacySettings = yield* PrivacySettingsService
  const blocks = yield* BlocksService
  const folders = yield* FolderService
  const stickers = yield* StickerService
  const statusRules = yield* StatusRulesService
  const channels = yield* ChannelService
  const groups = yield* GroupService
  const groupPeople = yield* GroupPeople
  const invites = yield* GroupInvites
  const deletion = yield* GroupDeletion
  const roles = yield* RoleService
  const notices = yield* GroupNotices
  const overwrites = yield* OverwriteService
  const bans = yield* BanService
  const conversations = yield* ConversationService
  const requests = yield* ChatRequests
  const messages = yield* MessageService
  const threads = yield* ThreadService
  const pins = yield* PinService
  const media = yield* MediaService
  const linkPreviews = yield* LinkPreviews
  const inbox = yield* InboxService
  const stories = yield* StoryService
  const events = yield* LiveEvents
  const conversationClient = yield* Conversation.client
  const presenceClient = yield* Presence.client
  const settle = yield* makeSettleBots
  /** Nobody posts before they agree to the server's policies (specs/policies/SPEC.md §3). */
  const posting = (yield* Policies).requireAgreed(me)
  /** Who came or went sees, or no longer sees, the Group's summaries. */
  const tellSummaries = (yield* SummaryChanges).drain.pipe(Effect.ignoreCause)
  /** A Group was deleted or came back: its Bots' turns stop, and its sticker packs and summaries move. It stays so if that fails. */
  const groupMoved = (groupId: GroupId, moved: { people: ReadonlyArray<PersonId>; bots: ReadonlyArray<BotId> }) =>
    settle(moved.bots).pipe(
      Effect.catchCause((cause) => Effect.logError(`stopping the Bots of ${groupId} failed`, cause)),
      Effect.andThen(stickers.groupMoved(groupId, moved.people)),
      Effect.andThen(tellSummaries),
    )
  const bot = yield* botHandlers

  // When the socket closes, its presence clients leave right away instead of timing out.
  const heartbeatClients = new Set<string>()
  yield* Effect.addFinalizer(() =>
    Effect.forEach(heartbeatClients, (clientId) => presenceClient(me).Disconnect({ clientId }), { discard: true }).pipe(
      Effect.ignoreCause,
    ),
  )

  const inConversation = (conversationId: ConversationId) => conversationClient(conversationId)

  return NawahRpcs.of({
    ...bot,
    "me.get": () =>
      people
        .withStatus([me], me)
        .pipe(Effect.flatMap(([p]) => (p ? Effect.succeed(p) : Effect.die(new NotFound({ what: "person", id: me }))))),
    "me.setStatus": (status) => presenceClient(me).SetStatus(status).pipe(dieCluster),
    "me.setPhoto": ({ photo }) => photos.setMine(me, photo),
    "accounts.photo": ({ memberId }) => photos.photo(me, memberId),
    "me.heartbeat": ({ clientId, idle }) => {
      if (!heartbeatClients.has(clientId) && heartbeatClients.size >= MAX_HEARTBEAT_CLIENTS)
        return Effect.fail(new Invalid({ message: "Too many clients on this connection" }))
      heartbeatClients.add(clientId)
      return presenceClient(me).Heartbeat({ clientId, idle }).pipe(dieCluster)
    },
    "me.update": ({ displayName, handle }) =>
      profile.update(me, displayName, handle).pipe(Effect.tap(() => stickers.ownerRenamed(me))),
    "me.changePassword": ({ current, next }) => auth.changePassword(me, sessionId, current, next),
    "me.sessions": () => auth.sessions(me, sessionId),
    "me.revokeSession": ({ sessionId: id }) => auth.revokeSession(me, id),
    "me.revokeOtherSessions": () => auth.revokeOtherSessions(me, sessionId),
    "people.search": ({ query, limit }) => people.search(me, query, limit),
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
    "home.list": () => conversations.home(me),
    "folders.get": () => folders.get(me),
    "folders.create": ({ draft }) => folders.create(me, draft),
    "folders.update": ({ id, draft }) => folders.update(me, id, draft),
    "folders.delete": ({ id }) => folders.remove(me, id),
    "folders.reorder": ({ ids }) => folders.reorder(me, ids),
    "folders.setChat": ({ id, chat, member }) => folders.setChat(me, id, chat, member),
    "folders.pin": ({ folderId, chat, pinned }) => folders.pin(me, folderId, chat, pinned),
    "folders.reorderPins": ({ folderId, chats }) => folders.reorderPins(me, folderId, chats),
    "chats.mute": ({ chat, until }) =>
      chat._tag === "Thread" ? threads.mute(me, chat.id, until) : folders.mute(me, chat, until),
    "stickers.library": () => stickers.library(me),
    "stickers.changes": () => stickers.changes(me),
    "stickers.pack": ({ id }) => stickers.pack(me, id),
    "stickers.createPack": ({ name, share, groupId }) => stickers.createPack(me, name, share, groupId),
    "stickers.updatePack": ({ id, name, share }) => stickers.updatePack(me, id, name, share),
    "stickers.deletePack": ({ id }) => stickers.deletePack(me, id),
    "stickers.addPack": ({ id, added }) => stickers.addPack(me, id, added),
    "stickers.reorderPacks": ({ ids }) => stickers.reorderPacks(me, ids),
    "stickers.add": ({ packId, mediaId, draft }) => stickers.add(me, packId, mediaId, draft),
    "stickers.update": ({ id, draft }) => stickers.update(me, id, draft),
    "stickers.remove": ({ id }) => stickers.remove(me, id),
    "stickers.reorder": ({ packId, ids }) => stickers.reorder(me, packId, ids),
    "stickers.copy": ({ stickerId, packIds }) => stickers.copy(me, stickerId, packIds),
    "stickers.save": ({ stickerId, saved }) => stickers.save(me, stickerId, saved),
    "statusRules.get": () => statusRules.get(me),
    "statusRules.saveGroup": ({ id, draft }) => statusRules.saveGroup(me, id, draft),
    "statusRules.deleteGroup": ({ id }) => statusRules.deleteGroup(me, id),
    "statusRules.reorder": ({ ids }) => statusRules.reorder(me, ids),
    "statusRules.pause": ({ until }) => statusRules.pause(me, until),
    "statusRules.setTimeZone": ({ timeZone }) => statusRules.setTimeZone(me, timeZone),
    "statusRules.savePlace": ({ id, draft }) => statusRules.savePlace(me, id, draft),
    "statusRules.deletePlace": ({ id }) => statusRules.deletePlace(me, id),
    "statusRules.placeEvent": ({ placeId, kind, at, deviceId }) =>
      statusRules.placeEvent(me, placeId, kind, at, deviceId),

    "channels.create": (p) => channels.create(me, p),
    "channels.update": (p) => channels.update(me, p),
    "channels.setPhoto": ({ channelId, photo }) => channels.setPhoto(me, channelId, photo),
    "channels.photo": ({ channelId }) => channels.photo(me, channelId),
    "channels.delete": ({ channelId }) => channels.delete(me, channelId),
    "channels.setTopics": ({ channelId, topics }) => channels.setTopics(me, channelId, topics),
    "channels.setPostTopic": ({ messageId, topicId }) => channels.setPostTopic(me, messageId, topicId),
    "channels.mine": () => channels.mine(me),
    "channels.get": ({ channelId }) => channels.get(me, channelId),
    "channels.resolve": ({ handle }) => channels.resolve(me, handle),
    "channels.previewInvite": ({ code }) => channels.previewInvite(me, code),
    "channels.join": (p) => channels.join(me, p),
    "channels.leave": ({ channelId }) => channels.leave(me, channelId),
    "channels.setMembership": ({ channelId, showIn, topics }) => channels.setMembership(me, channelId, showIn, topics),
    "channels.mute": ({ channelId, until }) => channels.mute(me, channelId, until),
    "channels.inviteCode": ({ channelId }) => channels.inviteCode(me, channelId),
    "channels.resetInvite": ({ channelId }) => channels.resetInvite(me, channelId),
    "channels.subscribers": ({ channelId, before, limit }) => channels.subscribers(me, channelId, before, limit),
    "channels.setRole": ({ channelId, memberId, role }) => channels.setRole(me, channelId, memberId, role),
    "channels.addBot": ({ channelId, botId }) => channels.addBot(me, channelId, botId),
    "channels.remove": ({ channelId, memberId }) => channels.remove(me, channelId, memberId),
    "channels.link": (p) => channels.link(me, p),
    "channels.unlink": ({ channelId, groupId }) => channels.unlink(me, channelId, groupId),
    "channels.links": ({ channelId }) => channels.links(me, channelId),
    "feed.posts": ({ folderId, channelId, before, limit }) =>
      channels.feedPosts(me, folderId, channelId, before, limit),
    "feed.saved": ({ before, limit }) => channels.savedPosts(me, before, limit),
    "feed.savedIds": () => channels.savedPostIds(me),
    "feed.setSaved": ({ messageId, saved }) => channels.setSavedPost(me, messageId, saved),
    "feed.prefs": () => channels.feedPrefs(me),
    "feed.setPrefs": ({ prefs }) => channels.setFeedPrefs(me, prefs),

    "groups.create": ({ name, firstRoomName, memberIds }) => groups.create(me, name, firstRoomName, memberIds),
    "groups.update": ({ groupId, name }) =>
      groups.update(me, groupId, name).pipe(Effect.tap(() => stickers.groupRenamed(groupId))),
    "groups.setPhoto": ({ groupId, photo }) => groups.setPhoto(me, groupId, photo),
    "groups.photo": ({ groupId }) => groups.photo(me, groupId),
    "groups.systemMessages": ({ groupId }) => notices.settings(me, groupId),
    "groups.setSystemMessages": ({ groupId, joinRoomId, showRemover }) =>
      notices.set(me, groupId, joinRoomId, showRemover),
    "groups.get": ({ groupId }) => groups.get(me, groupId),
    "groups.members": ({ groupId }) => groups.members(me, groupId),
    "groups.createSection": ({ groupId, name }) => groups.createSection(me, groupId, name),
    "groups.updateSection": ({ sectionId, name }) => groups.updateSection(me, sectionId, name),
    "groups.deleteSection": ({ sectionId }) => groups.deleteSection(me, sectionId),
    "groups.createRoom": ({ groupId, name, sectionId, topic, icon, private: priv, kind }) =>
      groups.createRoom(me, groupId, name, sectionId, topic, icon ?? null, priv ?? null, kind ?? "chat"),
    "groups.updateRoom": ({ roomId, name, topic, icon, tags }) =>
      groups.updateRoom(me, roomId, name, topic, icon, tags),
    "groups.moveRoom": ({ roomId, sectionId, position }) => groups.moveRoom(me, roomId, sectionId, position),
    "groups.deleteRoom": ({ roomId }) => groups.deleteRoom(me, roomId),
    "groups.createInvite": ({ groupId, expiresInMs, maxUses }) =>
      groups.createInvite(me, groupId, expiresInMs, maxUses),
    "groups.previewInvite": ({ code }) => groups.previewInvite(code),
    // Joining and leaving move the Group's sticker packs in and out of a person's Stickers tab.
    "groups.join": ({ code }) =>
      groups.join(me, code).pipe(
        Effect.tap((group) => stickers.memberMoved(group.id, me)),
        Effect.tap(tellSummaries),
      ),
    "groups.addBot": ({ groupId, botId }) => groups.addBot(me, groupId, botId),
    "groups.removeMember": ({ groupId, memberId }) =>
      groups
        .removeMember(me, groupId, memberId)
        .pipe(
          Effect.flatMap(settle),
          Effect.andThen(stickers.memberMoved(groupId, memberId)),
          Effect.andThen(tellSummaries),
        ),
    "groups.leave": ({ groupId }) =>
      groups
        .leave(me, groupId)
        .pipe(Effect.flatMap(settle), Effect.andThen(stickers.memberMoved(groupId, me)), Effect.andThen(tellSummaries)),
    "groups.ban": ({ groupId, memberId, reason }) =>
      bans
        .ban(me, groupId, memberId, reason)
        .pipe(
          Effect.flatMap(settle),
          Effect.andThen(stickers.memberMoved(groupId, memberId)),
          Effect.andThen(tellSummaries),
        ),
    "groups.unban": ({ groupId, memberId }) => bans.unban(me, groupId, memberId),
    "groups.bans": ({ groupId, before, limit }) => bans.list(me, groupId, before, limit),
    "groups.transferOwnership": ({ groupId, personId }) =>
      stickers.editorsChange({ groupId }, roles.transferOwnership(me, groupId, personId)),
    "groups.addPeople": ({ groupId, personIds }) =>
      groupPeople.add(me, groupId, personIds).pipe(
        Effect.tap(({ added }) =>
          Effect.forEach(added, (m) => stickers.memberMoved(groupId, m.memberId), { discard: true }),
        ),
        Effect.tap(tellSummaries),
      ),
    "groups.memberPage": ({ groupId, query, after, limit }) => groupPeople.page(me, groupId, query, after, limit),
    "groups.invites": ({ groupId, after, limit }) => invites.list(me, groupId, after, limit),
    "groups.stopInvite": ({ groupId, code }) => invites.stop(me, groupId, code),
    // Not to be cut off halfway when the app hangs up: the Bots stop too.
    "groups.delete": ({ groupId }) =>
      deletion.remove(me, groupId).pipe(
        Effect.tap((moved) => groupMoved(groupId, moved)),
        Effect.map(({ deleted }) => deleted),
        Effect.uninterruptible,
      ),
    "groups.deleted": () => deletion.list(me),
    "groups.restore": ({ groupId }) =>
      deletion.restore(me, groupId).pipe(
        Effect.tap((moved) => groupMoved(groupId, moved)),
        Effect.map(({ group }) => group),
        Effect.uninterruptible,
      ),

    "roles.list": ({ groupId }) => roles.list(me, groupId),
    "roles.create": ({ groupId, ...fields }) => roles.create(me, groupId, fields),
    "roles.update": ({ roleId, ...patch }) => stickers.editorsChange({ roleId }, roles.update(me, roleId, patch)),
    "roles.delete": ({ roleId }) => stickers.editorsChange({ roleId }, roles.remove(me, roleId)),
    "roles.move": ({ roleId, position }) => roles.move(me, roleId, position),
    "roles.assign": ({ groupId, memberId, roleId }) =>
      stickers.editorsChange({ groupId }, roles.assign(me, groupId, memberId, roleId, true)),
    "roles.unassign": ({ groupId, memberId, roleId }) =>
      stickers.editorsChange({ groupId }, roles.assign(me, groupId, memberId, roleId, false)),
    "overwrites.get": ({ scope }) => overwrites.get(me, scope),
    "overwrites.set": ({ scope, target, allow, deny }) => overwrites.set(me, scope, target, allow, deny),

    "conversations.get": ({ conversationId }) => conversations.get(me, conversationId),
    "chats.open": ({ personId }) => conversations.openChat(me, personId),
    "conversations.markRead": ({ conversationId, seq }) =>
      inConversation(conversationId).MarkRead({ actor: me, conversationId, seq }).pipe(dieCluster),
    "conversations.markDelivered": ({ marks }) =>
      Effect.forEach(
        marks,
        ({ conversationId, seq }) =>
          inConversation(conversationId).MarkDelivered({ actor: me, conversationId, seq }).pipe(dieCluster),
        { concurrency: 10, discard: true },
      ),
    "conversations.markAllDelivered": () => conversations.markAllDelivered(me),
    "conversations.typing": ({ conversationId, threadRootId }) =>
      conversations.require(conversationId, me).pipe(
        // While a Chat is a request, nobody sees the other write.
        Effect.flatMap(({ conversation }) =>
          conversation.request === null ? conversations.participantPersons(conversationId) : Effect.succeed([]),
        ),
        Effect.flatMap((ids) =>
          events.publish(
            ids.filter((p: PersonId) => p !== me),
            { _tag: "Typing", conversationId, threadRootId: threadRootId ?? null, memberId: asMember(me) },
          ),
        ),
      ),

    "messages.list": ({ conversationId, beforeSeq, limit }) => messages.list(me, conversationId, beforeSeq, limit),
    "messages.search": ({ conversationId, query, limit }) => messages.search(me, conversationId, query, limit),
    "messages.send": ({
      conversationId,
      body,
      content,
      clientId,
      threadRootId,
      alsoSentToRoom,
      replyToId,
      post,
      topicId,
      linkPreview,
      visibility,
      stickers: spans,
    }) =>
      Effect.andThen(
        posting,
        inConversation(conversationId)
          .Send({
            conversationId,
            authorId: me,
            body,
            content: content ?? null,
            clientId,
            threadRootId,
            alsoSentToRoom,
            replyToId: replyToId ?? null,
            post: post ?? null,
            topicId: topicId ?? null,
            ...(linkPreview !== undefined ? { linkPreview } : {}),
            ...(visibility !== undefined ? { visibility } : {}),
            ...(spans !== undefined ? { stickers: spans } : {}),
          })
          .pipe(dieCluster),
      ),
    "messages.forward": ({ messageIds, toConversationId, hideSender, clientId }) =>
      Effect.andThen(
        posting,
        inConversation(toConversationId)
          .Forward({ actor: me, messageIds, toConversationId, hideSender, clientId })
          .pipe(dieCluster),
      ),
    "messages.edit": ({ messageId, body, stickers: spans }) =>
      posting.pipe(
        Effect.andThen(messages.conversationOf(messageId)),
        Effect.flatMap((c) =>
          inConversation(c)
            .Edit({ actor: me, messageId, body, ...(spans !== undefined ? { stickers: spans } : {}) })
            .pipe(dieCluster),
        ),
      ),
    "links.preview": ({ url }) => linkPreviews.preview(me, url),
    "messages.removeLinkPreview": ({ messageId }) => messages.removeLinkPreview(me, messageId),
    "media.ticket": () => media.ticket(me, sessionId),
    "polls.vote": ({ messageId, optionIds }) => messages.vote(me, messageId, optionIds),
    "polls.close": ({ messageId }) => messages.closePoll(me, messageId),
    "todos.mark": ({ messageId, itemId, done }) => messages.mark(me, messageId, itemId, done),
    "messages.delete": ({ messageId }) =>
      messages
        .conversationOf(messageId)
        .pipe(Effect.flatMap((c) => inConversation(c).Delete({ actor: me, messageId }).pipe(dieCluster))),
    "messages.receipts": ({ messageId }) => messages.receipts(me, messageId),
    "messages.react": ({ messageId, emoji, on, stickerId }) =>
      messages.conversationOf(messageId).pipe(
        Effect.flatMap((c) =>
          inConversation(c)
            .React({ actor: me, messageId, emoji, on, stickerId: stickerId ?? null })
            .pipe(dieCluster),
        ),
      ),
    "messages.pin": ({ messageId, pinned, forEveryone, notify }) =>
      pins.pin(me, messageId, pinned, forEveryone, notify),
    "messages.pinned": ({ conversationId, threadRootId }) => pins.pinned(me, conversationId, threadRootId),
    "messages.unpinAll": ({ conversationId, threadRootId }) => pins.unpinAll(me, conversationId, threadRootId),
    "threads.list": ({ rootMessageId, beforeSeq, limit }) => messages.thread(me, rootMessageId, beforeSeq, limit),

    "threads.rename": ({ rootMessageId, title }) => messages.rename(me, rootMessageId, title),
    "threads.setTags": ({ rootMessageId, tagIds }) => threads.setTags(me, rootMessageId, tagIds),
    "threads.inConversation": ({ conversationId, closed, subscribed, before, limit }) =>
      threads.inConversation(me, conversationId, closed, subscribed, before, limit),
    "threads.close": ({ rootMessageId }) => threads.setClosed(me, rootMessageId, true),
    "threads.reopen": ({ rootMessageId }) => threads.setClosed(me, rootMessageId, false),
    "threads.delete": ({ rootMessageId }) =>
      messages
        .conversationOf(rootMessageId)
        .pipe(Effect.flatMap((c) => inConversation(c).DeleteThread({ actor: me, rootMessageId }).pipe(dieCluster))),
    "threads.markRead": ({ rootMessageId }) => threads.markRead(me, rootMessageId),
    "threads.subscribe": ({ rootMessageId, on }) => threads.subscribe(me, rootMessageId, on),

    "inbox.list": ({ beforeCreatedAt, limit }) => inbox.list(me, beforeCreatedAt, limit),
    "inbox.markRead": ({ ids }) => inbox.markRead(me, ids),

    "stories.feed": () => stories.feed(me),
    "stories.post": (input) => Effect.andThen(posting, stories.post(me, input)),
    "stories.delete": ({ storyId }) => stories.delete(me, storyId),
    "stories.keep": ({ storyId, keep }) => stories.keep(me, storyId, keep),
    "stories.view": ({ storyId }) => stories.view(me, storyId),
    "stories.react": ({ storyId, emoji }) => stories.react(me, storyId, emoji),
    "stories.reply": ({ storyId, body, clientId }) =>
      Effect.andThen(posting, stories.reply(me, storyId, body, clientId)),
    "stories.viewers": ({ storyId, offset, limit }) => stories.viewers(me, storyId, offset, limit),
    "stories.profile": ({ owner, offset, limit }) => stories.profile(me, owner, offset, limit),
    "stories.archive": ({ offset, limit }) => stories.archive(me, offset, limit),
    "stories.setEnabled": ({ enabled }) => stories.setEnabled(me, enabled),
    "stories.setCloseFriends": ({ personIds }) => stories.setCloseFriends(me, personIds),
    "stories.hide": ({ owner, hidden }) => stories.hide(me, owner, hidden),

    "events.subscribe": () => events.subscribe(me),
  })
})

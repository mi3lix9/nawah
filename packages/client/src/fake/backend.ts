// `?fake=1`: every NawahRpcs handler over the in-memory FakeDb, served to the
// app through RpcTest, so the app uses the same typed client as with a server.
import {
  AgainstRules,
  FAILURES,
  AgentRpcs,
  ChatRpcs,
  Conflict,
  ConsentRpcs,
  ReportRpcs,
  DEFAULT_PUSH_SETTINGS,
  Forbidden,
  Invalid,
  NawahRpcs,
  NotFound,
  type LiveEvent,
  type Media,
  type Person,
  PushRpcs,
  type SummaryEvent,
  SummaryRpcs,
} from "@nawah/contracts"
import { policyDoc } from "@nawah/contracts/policies"
import { Effect, Layer, Queue, Stream } from "effect"
import { RpcTest } from "effect/rpc"
import {
  AuthFailed,
  type Call,
  guardSummaries,
  type LiveSignal,
  NawahClient,
  type NawahClientShape,
  Offline,
  type SummarySignal,
  type UploadProgress,
} from "../NawahClient.ts"
import { authFailed } from "../authWords.ts"
import { tClient } from "../messages.ts"
import { FakeDb, FakeError, fakeLinkPreview } from "./db.ts"
import type { FakeTrouble } from "./trouble.ts"

const gone = () => new Offline({ message: tClient("fail.offline") })

/** The time a file takes, in ten steps; the connection can go in the middle. */
const slowly = (trouble: FakeTrouble, onProgress: UploadProgress | undefined) =>
  Effect.gen(function* () {
    for (let i = 0; i < 10; i++) {
      if (!trouble.online) return yield* Effect.fail(gone())
      if (trouble.upload === 0) return
      yield* Effect.sleep(trouble.upload / 10)
      onProgress?.((i + 1) / 10)
    }
  })

const toApiError = (e: unknown) => {
  if (e instanceof FakeError) {
    const code = e.code === undefined ? {} : { code: e.code }
    switch (e.tag) {
      case "NotFound":
        return new NotFound({ what: e.message, id: "" })
      case "Forbidden":
        return new Forbidden({ message: e.message, ...code })
      case "Conflict":
        return new Conflict({ message: e.message, ...code })
      case "Invalid":
        return new Invalid({ message: e.message, ...code })
      case "AgainstRules":
        return new AgainstRules()
    }
  }
  return new Invalid({ message: String(e) })
}

/** blob: where the platform has it (browser, Bun), else a data: URL (React Native). */
const fileUrl = async (file: Blob) => {
  // React Native's Blob has no arrayBuffer() and its createObjectURL throws; its FileReader reads a data: URL.
  if (typeof file.arrayBuffer !== "function")
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error ?? new Error("Can't read the file"))
      reader.readAsDataURL(file)
    })
  if (typeof URL.createObjectURL === "function") return URL.createObjectURL(file)
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ""
  for (const b of bytes) binary += String.fromCharCode(b)
  return `data:${file.type || "application/octet-stream"};base64,${btoa(binary)}`
}

const run = <A>(f: () => A) => Effect.try({ try: f, catch: toApiError })

export const fakeHandlers = (db: FakeDb) => {
  /** `run`, for what a person posts. */
  const post = <A>(f: () => A) =>
    run(() => {
      db.requireAgreed()
      return f()
    })
  return NawahRpcs.toLayer(
    NawahRpcs.of({
      "me.get": () => run(() => ({ person: db.people.get(db.meId)!, status: db.status.get(db.meId)! })),
      "me.setStatus": ({ custom, dnd, dndUntil }) => run(() => db.setStatus(custom, dnd, dndUntil)),
      "me.setPhoto": ({ photo }) => run(() => db.setMyPhoto(photo)),
      "accounts.photo": ({ memberId }) => run(() => db.accountPhoto(memberId)),
      "me.heartbeat": () => Effect.void,
      "me.update": ({ displayName, handle }) => run(() => db.updateProfile(displayName, handle)),
      "me.changePassword": ({ current, next }) => run(() => db.changePassword(current, next)),
      "me.sessions": () => run(() => db.sessions),
      "me.revokeSession": ({ sessionId }) => run(() => db.revokeSession(sessionId)),
      "me.revokeOtherSessions": () =>
        run(() => {
          db.sessions = db.sessions.filter((s) => s.current)
        }),
      "me.deletionPlan": () => run(() => db.deletionPlan()),
      "people.search": ({ query, limit }) => run(() => db.search(query, limit)),
      "home.list": () => run(() => db.homeRows()),
      "folders.get": () => run(() => db.folders.state),
      "stickers.library": () => run(() => db.stickers.library),
      "stickers.changes": () =>
        Stream.callback<"changed">((queue) =>
          Effect.acquireRelease(
            Effect.sync(() => db.stickers.listen(() => Queue.offerUnsafe(queue, "changed"))),
            (off) => Effect.sync(off),
          ),
        ),
      "stickers.pack": ({ id }) => run(() => db.stickers.pack(id)),
      "stickers.createPack": ({ name, share, groupId }) => run(() => db.stickers.createPack(name, share, groupId)),
      "stickers.updatePack": ({ id, name, share }) => run(() => db.stickers.updatePack(id, name, share)),
      "stickers.deletePack": ({ id }) => run(() => db.stickers.deletePack(id)),
      "stickers.addPack": ({ id, added }) => run(() => db.stickers.addPack(id, added)),
      "stickers.reorderPacks": ({ ids }) => run(() => db.stickers.reorderPacks(ids)),
      "stickers.add": ({ packId, mediaId, draft }) => run(() => db.stickers.add(packId, mediaId, draft)),
      "stickers.update": ({ id, draft }) => run(() => db.stickers.update(id, draft)),
      "stickers.remove": ({ id }) => run(() => db.stickers.remove(id)),
      "stickers.reorder": ({ packId, ids }) => run(() => db.stickers.reorder(packId, ids)),
      "stickers.copy": ({ stickerId, packIds }) => run(() => db.stickers.copy(stickerId, packIds)),
      "stickers.save": ({ stickerId, saved }) => run(() => db.stickers.save(stickerId, saved)),
      "statusRules.get": () => run(() => db.statusRules.state),
      "statusRules.saveGroup": ({ id, draft }) => run(() => db.statusRules.saveGroup(id, draft)),
      "statusRules.deleteGroup": ({ id }) => run(() => db.statusRules.deleteGroup(id)),
      "statusRules.reorder": ({ ids }) => run(() => db.statusRules.reorder(ids)),
      "statusRules.pause": ({ until }) => run(() => db.statusRules.pause(until)),
      "statusRules.setTimeZone": ({ timeZone }) => run(() => db.statusRules.setTimeZone(timeZone)),
      "statusRules.savePlace": ({ id, draft }) => run(() => db.statusRules.savePlace(id, draft)),
      "statusRules.deletePlace": ({ id }) => run(() => db.statusRules.deletePlace(id)),
      "statusRules.placeEvent": ({ placeId, kind, at, deviceId }) =>
        run(() => db.statusRules.placeEvent(placeId, kind, at, deviceId)),
      "folders.create": ({ draft }) => run(() => db.folders.create(draft)),
      "folders.update": ({ id, draft }) => run(() => db.folders.update(id, draft)),
      "folders.delete": ({ id }) => run(() => db.folders.remove(id)),
      "folders.reorder": ({ ids }) => run(() => db.folders.reorder(ids)),
      "folders.setChat": ({ id, chat, member }) => run(() => db.folders.setChat(id, chat, member)),
      "folders.pin": ({ folderId, chat, pinned }) => run(() => db.folders.pin(folderId, chat, pinned)),
      "folders.reorderPins": ({ folderId, chats }) => run(() => db.folders.reorderPins(folderId, chats)),
      "chats.mute": ({ chat, until }) =>
        run(() => (chat._tag === "Thread" ? db.chats.muteThread(chat.id, until) : db.folders.mute(chat, until))),
      "groups.create": ({ name, firstRoomName, memberIds }) =>
        run(() => db.createGroup(name, firstRoomName, memberIds)),
      "groups.update": ({ groupId, name }) => run(() => db.updateGroup(groupId, name)),
      "groups.setPhoto": ({ groupId, photo }) => run(() => db.setGroupPhoto(groupId, photo)),
      "groups.photo": ({ groupId }) => run(() => db.groupPhoto(groupId)),
      "groups.systemMessages": ({ groupId }) => run(() => db.systemMessages(groupId)),
      "groups.setSystemMessages": ({ groupId, joinRoomId, showRemover }) =>
        run(() => db.setSystemMessages(groupId, joinRoomId, showRemover)),
      "groups.get": ({ groupId }) => run(() => db.groupInfo(groupId)),
      "groups.members": ({ groupId }) => run(() => db.groupMembers(groupId)),
      "groups.createSection": ({ groupId, name }) =>
        run(() => {
          db.requireRole(groupId, true)
          const section = { id: db.nextId("s") as never, groupId, name, position: db.sections.size }
          db.sections.set(section.id, section)
          db.emitGroup(groupId)
          return section
        }),
      "groups.updateSection": ({ sectionId, name }) =>
        run(() => {
          const section = db.sections.get(sectionId)
          if (!section) throw new FakeError("NotFound", "section")
          db.requireRole(section.groupId, true)
          const next = { ...section, name }
          db.sections.set(sectionId, next)
          db.emitGroup(section.groupId)
          return next
        }),
      "groups.deleteSection": ({ sectionId }) =>
        run(() => {
          const section = db.sections.get(sectionId)
          if (!section) throw new FakeError("NotFound", "section")
          db.requireRole(section.groupId, true)
          db.sections.delete(sectionId)
          for (const r of db.rooms.values())
            if (r.sectionId === sectionId) db.rooms.set(r.id, { ...r, sectionId: null })
          db.roleBook.forget({ kind: "section", id: sectionId })
          db.roleBook.sync(section.groupId)
        }),
      "groups.createRoom": ({ groupId, name, sectionId, topic, icon, private: priv, kind }) =>
        run(() => {
          db.requireRole(groupId, true)
          if ([...db.rooms.values()].some((r) => r.groupId === groupId && r.name === name)) {
            throw new FakeError("Conflict", `#${name} already exists`)
          }
          const room = db.addRoom(groupId, name, sectionId, topic, icon ?? null, kind ?? "chat")
          if (room.kind === "announcements") db.roleBook.makeAnnouncements(room)
          if (priv) db.roleBook.makePrivate(room, priv)
          else db.emitGroup(groupId)
          return room
        }),
      "groups.updateRoom": ({ roomId, name, topic, icon, tags }) =>
        run(() => {
          const room = db.rooms.get(roomId)
          if (!room) throw new FakeError("NotFound", "room")
          db.requireRole(room.groupId, true)
          if ([...db.rooms.values()].some((r) => r.groupId === room.groupId && r.name === name && r.id !== roomId)) {
            throw new FakeError("Conflict", `#${name} already exists`)
          }
          const tagged = tags === undefined ? room : db.setRoomTags(room, tags)
          const next = { ...tagged, name, topic, icon: icon === undefined ? room.icon : icon }
          db.rooms.set(roomId, next)
          db.emitGroup(room.groupId)
          return next
        }),
      "groups.moveRoom": ({ roomId, sectionId, position }) =>
        run(() => {
          const room = db.rooms.get(roomId)
          if (!room) throw new FakeError("NotFound", "room")
          db.requireRole(room.groupId, true)
          const next = { ...room, sectionId, position }
          db.rooms.set(roomId, next)
          if (room.sectionId !== sectionId) db.roleBook.sync(room.groupId)
          else db.emitGroup(room.groupId)
          return next
        }),
      "groups.deleteRoom": ({ roomId }) =>
        run(() => {
          const room = db.rooms.get(roomId)
          if (!room) throw new FakeError("NotFound", "room")
          db.requireRole(room.groupId, true)
          if ([...db.rooms.values()].filter((r) => r.groupId === room.groupId).length <= 1)
            throw new FakeError("Invalid", "A Group needs at least one room")
          db.rooms.delete(roomId)
          db.roleBook.forget({ kind: "room", id: roomId })
          db.conversations.delete(room.conversationId)
          db.emitGroup(room.groupId)
        }),
      "groups.createInvite": ({ groupId, expiresInMs, maxUses }) =>
        run(() => db.createInvite(groupId, expiresInMs, maxUses)),
      "groups.previewInvite": ({ code }) => run(() => db.previewInvite(code)),
      "groups.join": ({ code }) => run(() => db.join(code)),
      "groups.addBot": ({ groupId, botId }) => run(() => db.addBotToGroup(groupId, botId)),
      "groups.removeMember": ({ groupId, memberId }) => run(() => db.removeMember(groupId, memberId)),
      "groups.leave": ({ groupId }) => run(() => db.leave(groupId)),
      "groups.ban": ({ groupId, memberId, reason }) => run(() => db.roleBook.ban(groupId, memberId, reason)),
      "groups.unban": ({ groupId, memberId }) => run(() => db.roleBook.unban(groupId, memberId)),
      "groups.bans": ({ groupId, before, limit }) => run(() => db.roleBook.banList(groupId, before, limit)),
      "groups.transferOwnership": ({ groupId, personId }) =>
        run(() => db.roleBook.transferOwnership(groupId, personId)),
      "groups.addPeople": ({ groupId, personIds }) => run(() => db.groupLife.addPeople(groupId, personIds)),
      "groups.invites": ({ groupId, after, limit }) => run(() => db.groupLife.invites(groupId, after, limit)),
      "groups.stopInvite": ({ groupId, code }) => run(() => db.groupLife.stopInvite(groupId, code)),
      "groups.delete": ({ groupId }) => run(() => db.groupLife.remove(groupId)),
      "groups.deleted": () => run(() => db.groupLife.list()),
      "groups.restore": ({ groupId }) => run(() => db.groupLife.restore(groupId)),
      "groups.memberPage": ({ groupId, query, after, limit }) =>
        run(() => db.groupLife.memberPage(groupId, query, after, limit)),
      "roles.list": ({ groupId }) => run(() => db.roleBook.list(groupId)),
      "roles.create": ({ groupId, ...fields }) => run(() => db.roleBook.create(groupId, fields)),
      "roles.update": ({ roleId, ...patch }) => run(() => db.roleBook.update(roleId, patch)),
      "roles.delete": ({ roleId }) => run(() => db.roleBook.remove(roleId)),
      "roles.move": ({ roleId, position }) => run(() => db.roleBook.move(roleId, position)),
      "roles.assign": ({ groupId, memberId, roleId }) => run(() => db.roleBook.assign(groupId, memberId, roleId, true)),
      "roles.unassign": ({ groupId, memberId, roleId }) =>
        run(() => db.roleBook.assign(groupId, memberId, roleId, false)),
      "overwrites.get": ({ scope }) => run(() => db.roleBook.overwritesGet(scope)),
      "overwrites.set": ({ scope, target, allow, deny }) =>
        run(() => db.roleBook.overwritesSet(scope, target, allow, deny)),
      "channels.create": (input) => run(() => db.channels.create(input)),
      "channels.update": (input) => run(() => db.channels.update(input)),
      "channels.setPhoto": ({ channelId, photo }) => run(() => db.channels.setPhoto(channelId, photo)),
      "channels.photo": ({ channelId }) => run(() => db.channels.photo(channelId)),
      "channels.delete": ({ channelId }) => run(() => db.channels.delete(channelId)),
      "channels.setTopics": ({ channelId, topics }) => run(() => db.channels.setTopics(channelId, topics)),
      "channels.setPostTopic": ({ messageId, topicId }) => run(() => db.channels.setPostTopic(messageId, topicId)),
      "channels.mine": () => run(() => db.channels.listMine()),
      "channels.get": ({ channelId }) => run(() => db.channels.getRow(channelId)),
      "channels.resolve": ({ handle }) => run(() => db.channels.resolve(handle)),
      "channels.previewInvite": ({ code }) => run(() => db.channels.previewInvite(code)),
      "channels.join": (input) => run(() => db.channels.join(input)),
      "channels.leave": ({ channelId }) => run(() => db.channels.leave(channelId)),
      "channels.setMembership": ({ channelId, showIn, topics }) =>
        run(() => db.channels.setMembership(channelId, showIn, topics)),
      "channels.mute": ({ channelId, until }) => run(() => db.channels.mute(channelId, until)),
      "channels.inviteCode": ({ channelId }) => run(() => db.channels.inviteCode(channelId)),
      "channels.resetInvite": ({ channelId }) => run(() => db.channels.resetInvite(channelId)),
      "channels.subscribers": ({ channelId, before, limit }) =>
        run(() => db.channels.subscribers(channelId, before, limit)),
      "channels.setRole": ({ channelId, memberId, role }) => run(() => db.channels.setRole(channelId, memberId, role)),
      "channels.transferOwnership": ({ channelId, personId }) =>
        run(() => db.channels.transferOwnership(channelId, personId)),
      "channels.addBot": ({ channelId, botId }) => run(() => db.channels.addBot(channelId, botId)),
      "channels.remove": ({ channelId, memberId }) => run(() => db.channels.remove(channelId, memberId)),
      "channels.link": (input) => run(() => db.channels.link(input)),
      "channels.unlink": ({ channelId, groupId }) => run(() => db.channels.unlink(channelId, groupId)),
      "channels.links": ({ channelId }) => run(() => db.channels.groupLinks(channelId)),
      "feed.posts": (input) => run(() => db.channels.feed(input)),
      "feed.saved": ({ before, limit }) => run(() => db.channels.savedPosts(before, limit)),
      "feed.savedIds": () => run(() => db.channels.savedIds()),
      "feed.setSaved": ({ messageId, saved }) => run(() => db.channels.setSaved(messageId, saved)),
      "feed.prefs": () => run(() => db.channels.prefs),
      "feed.setPrefs": ({ prefs }) => run(() => db.channels.setPrefs(prefs)),
      "conversations.get": ({ conversationId }) => run(() => db.conversationInfo(conversationId)),
      "chats.open": ({ personId }) => run(() => db.openChat(personId)),
      "conversations.markRead": ({ conversationId, seq }) => run(() => db.markRead(conversationId, seq)),
      "conversations.markDelivered": ({ marks }) => run(() => db.markDelivered(marks)),
      "conversations.markAllDelivered": () => run(() => db.markAllDelivered()),
      "conversations.typing": () => Effect.void,
      "messages.list": ({ conversationId, beforeSeq, limit }) =>
        Effect.promise(() => db.hold ?? Promise.resolve()).pipe(
          Effect.andThen(run(() => db.list(conversationId, beforeSeq, limit))),
        ),
      "messages.search": ({ conversationId, query, limit }) =>
        run(() => db.searchMessages(conversationId, query, limit)),
      "messages.send": (input) =>
        post(() => {
          if (!db.online) throw new FakeError("Invalid", "Lost the connection. Retrying…")
          return db.send(input)
        }),
      "messages.edit": ({ messageId, body, stickers }) => post(() => db.edit(messageId, body, stickers)),
      "links.preview": ({ url }) => run(() => fakeLinkPreview(url)),
      "messages.removeLinkPreview": ({ messageId }) => run(() => db.removeLinkPreview(messageId)),
      "messages.delete": ({ messageId }) => run(() => db.delete(messageId)),
      "media.ticket": () => Effect.succeed({ ticket: "fake", expiresAt: db.now() + 60 * 60_000 }),
      "polls.vote": ({ messageId, optionIds }) => run(() => db.vote(messageId, optionIds)),
      "polls.close": ({ messageId }) => run(() => db.closePoll(messageId)),
      "todos.mark": ({ messageId, itemId, done }) => run(() => db.markTodo(messageId, itemId, done)),
      "messages.forward": (input) => post(() => db.forward(input)),
      "messages.receipts": ({ messageId }) => run(() => db.messageReceipts(messageId)),
      "messages.react": ({ messageId, emoji, on, stickerId }) =>
        run(() => db.reactTo(messageId, emoji, on, stickerId ?? null)),
      "messages.pin": ({ messageId, pinned, forEveryone, notify }) =>
        run(() => db.pin(messageId, pinned, forEveryone, notify)),
      "messages.pinned": ({ conversationId, threadRootId }) => run(() => db.pinned(conversationId, threadRootId)),
      "messages.unpinAll": ({ conversationId, threadRootId }) => run(() => db.unpinAll(conversationId, threadRootId)),
      "threads.list": ({ rootMessageId, beforeSeq, limit }) => run(() => db.thread(rootMessageId, beforeSeq, limit)),
      "threads.rename": ({ rootMessageId, title }) => run(() => db.renameThread(rootMessageId, title)),
      "threads.setTags": ({ rootMessageId, tagIds }) => run(() => db.setPostTags(rootMessageId, tagIds)),
      "threads.inConversation": ({ conversationId, closed, subscribed, before, limit }) =>
        run(() => db.threadsIn(conversationId, closed, subscribed, before, limit)),
      "threads.close": ({ rootMessageId }) => run(() => db.setThreadClosed(rootMessageId, true)),
      "threads.reopen": ({ rootMessageId }) => run(() => db.setThreadClosed(rootMessageId, false)),
      "threads.delete": ({ rootMessageId }) => run(() => db.deleteThread(rootMessageId)),
      "threads.markRead": ({ rootMessageId }) => run(() => db.markThreadRead(rootMessageId)),
      "threads.subscribe": ({ rootMessageId, on }) => run(() => db.subscribeThread(rootMessageId, on)),
      "inbox.list": ({ limit }) =>
        run(() => db.inbox.filter((i) => i.kind === "approval" || !db.blocked.has(i.actorId)).slice(0, limit)),
      "inbox.markRead": ({ ids }) =>
        run(() => {
          for (const item of db.inbox)
            if (ids.includes(item.id) && item.readAt === null) Object.assign(item, { readAt: db.now() })
        }),
      "connectors.list": () => run(() => [...db.connectors]),
      "connectors.createLink": () => run(() => db.createLink()),
      "connectors.revoke": ({ connectorId }) => run(() => db.revoke(connectorId)),
      "connectors.projects": ({ connectorId }) => run(() => db.projects.get(connectorId) ?? []),
      "connectors.models": ({ connectorId }) => run(() => db.models(connectorId)),
      "bots.list": () => run(() => db.botsList()),
      "bots.create": (input) => run(() => db.createBot(input)),
      "bots.update": ({ botId, ...patch }) => run(() => db.updateBot(botId, patch)),
      "bots.myRunner": () => run(() => null),
      "bots.setRunner": () =>
        run(() => {
          throw new FakeError("Invalid", "A Bot runs only on its owner's computer")
        }),
      "bots.removeRunner": () => run(() => {}),
      "bots.grants": ({ botId }) => run(() => db.grantsOf(botId)),
      "bots.setGrant": ({ botId, subjectKind, subjectId, level }) =>
        run(() => db.setGrant(botId, subjectKind, subjectId, level)),
      "bots.removeGrant": ({ botId, subjectKind, subjectId }) =>
        run(() => db.removeGrant(botId, subjectKind, subjectId)),
      "bots.requests": () => run(() => db.openRequests()),
      "bots.answerRequest": ({ requestId, answer }) => run(() => db.answerRequest(requestId, answer)),
      "bots.activity": ({ botId, before, limit }) => run(() => db.botActivity(botId, before, limit)),
      "bots.guests": ({ conversationId, query, limit }) => run(() => db.guestBots(conversationId, query, limit)),
      "bots.newConversation": ({ conversationId }) => run(() => db.newConversation(conversationId)),
      "bots.setPhoto": ({ botId, photo }) => run(() => db.setBotPhoto(botId, photo)),
      "bots.delete": ({ botId }) => run(() => db.deleteBot(botId)),
      "bots.openChat": ({ botId }) => run(() => db.openBotChat(botId)),
      "bots.skills": ({ botId }) => run(() => db.botSkills(botId)),
      "bots.stop": ({ botId, turnId }) =>
        run(() => {
          db.ownBot(botId)
          db.stop(turnId)
        }),
      "approvals.get": ({ approvalId }) => run(() => db.approval(approvalId)),
      "approvals.pending": () => run(() => db.pendingApprovals()),
      "approvals.decide": ({ approvalId, decision }) => run(() => db.decide(approvalId, decision)),
      "approvals.answer": ({ approvalId, answers }) => run(() => db.answer(approvalId, answers)),
      "approvals.rules": ({ botId }) => run(() => db.rules.filter((r) => r.botId === botId)),
      "approvals.removeRule": ({ ruleId }) =>
        run(() => {
          const at = db.rules.findIndex((r) => r.id === ruleId)
          if (at >= 0) db.rules.splice(at, 1)
        }),
      "stories.feed": () => run(() => db.storyBook.feed()),
      "stories.post": (input) => post(() => db.storyBook.post(input)),
      "stories.delete": ({ storyId }) => run(() => db.storyBook.delete(storyId)),
      "stories.keep": ({ storyId, keep }) => run(() => db.storyBook.keep(storyId, keep)),
      "stories.view": ({ storyId }) => run(() => db.storyBook.markViewed(storyId)),
      "stories.react": ({ storyId, emoji }) => run(() => db.storyBook.react(storyId, emoji)),
      "stories.reply": ({ storyId, body, clientId }) => post(() => db.storyBook.reply(storyId, body, clientId)),
      "stories.viewers": ({ storyId, offset, limit }) => run(() => db.storyBook.viewers(storyId, offset, limit)),
      "stories.profile": ({ owner, offset, limit }) => run(() => db.storyBook.profile(owner, offset, limit)),
      "stories.archive": ({ offset, limit }) => run(() => db.storyBook.archive(offset, limit)),
      "stories.setEnabled": ({ enabled }) => run(() => db.storyBook.setEnabled(enabled)),
      "stories.setCloseFriends": ({ personIds }) => run(() => db.storyBook.setCloseFriends(personIds)),
      "stories.hide": ({ owner, hidden }) => run(() => db.storyBook.hide(owner, hidden)),
      "events.subscribe": () =>
        Stream.callback<LiveEvent>((queue) =>
          Effect.acquireRelease(
            Effect.sync(() => db.listen((e) => Queue.offerUnsafe(queue, e))),
            (off) => Effect.sync(off),
          ),
        ),
    }),
  )
}

/** AgentRpcs (specs/bot-platform/SPEC.md) over the same FakeDb: fake/agents.ts. */
export const fakeAgentHandlers = (db: FakeDb) =>
  AgentRpcs.toLayer(
    AgentRpcs.of({
      "server.mine": () => run(() => db.myServer()),
      "server.agree": ({ version }) => run(() => db.agree(version)),
      "server.groups": () => run(() => db.company.list()),
      "server.groupPeople": ({ groupId }) => run(() => db.company.people(groupId)),
      "server.setGroupOwner": ({ groupId, personId }) => run(() => db.company.setOwner(groupId, personId)),
      "server.deleteGroup": ({ groupId }) => run(() => db.company.remove(groupId)),
      "messages.hide": ({ messageIds }) => run(() => db.hide(messageIds)),
      "messages.deleteItem": ({ messageId, mediaId }) => run(() => db.deleteItem(messageId, mediaId)),
      "messages.shared": ({ conversationId, kind, beforeSeq, limit }) =>
        run(() => db.shared(conversationId, kind, beforeSeq, limit)),
      "chats.acceptRequest": ({ conversationId }) => run(() => db.acceptRequest(conversationId)),
      "chats.deleteRequest": ({ conversationId }) => run(() => db.deleteRequest(conversationId)),
      "agents.updateBot": ({ botId, ...patch }) => run(() => db.agents.updateBot(botId, patch)),
      "bots.move": ({ botId, connectorId, t3ProjectId }) => run(() => db.moveBot(botId, connectorId, t3ProjectId)),
      "bots.places": ({ botId }) => run(() => db.placesOf(botId)),
      "bots.setPlace": ({ botId, groupId, patch }) => run(() => db.setPlace(botId, groupId, patch)),
      "bots.inGroup": ({ groupId }) => run(() => db.kinds.inGroup(groupId)),
      "bots.kindChanges": ({ botId, kind, homeGroupId }) => run(() => db.kinds.changes(botId, kind, homeGroupId)),
      "bots.setKind": ({ botId, kind, homeGroupId }) => run(() => db.kinds.set(botId, kind, homeGroupId)),
      "agents.notes": ({ botId, groupId }) => run(() => db.agents.getNotes(botId, groupId)),
      "agents.setNotes": ({ botId, groupId, notes }) => run(() => db.agents.setNotes(botId, notes, groupId)),
      "automations.list": ({ botId }) => run(() => db.agents.list(botId)),
      "automations.save": ({ botId, id, draft }) => run(() => db.agents.save(botId, id, draft)),
      "automations.delete": ({ id }) => run(() => db.agents.remove(id)),
      "automations.runNow": ({ id, sample }) => run(() => db.agents.runNow(id, sample)),
      "automations.runs": ({ id, before }) => run(() => db.agents.runsOf(id, before ?? null)),
      "automations.rotateWebhook": ({ id }) => run(() => db.agents.rotate(id)),
      "automations.inGroup": ({ groupId }) => run(() => db.agents.inGroup(groupId)),
      "agents.activity": ({ botId }) => run(() => db.agents.activity(botId)),
      "agents.roster": ({ botId }) => run(() => db.agents.roster(botId)),
      "teamRuns.get": ({ rootMessageId }) => run(() => db.agents.teamRun(rootMessageId)),
      "teamRuns.stop": ({ runId }) => run(() => db.agents.stop(runId)),
      "teamRuns.continue": ({ runId }) => run(() => db.agents.continueRun(runId)),
      "connections.list": ({ groupId }) => run(() => db.agents.connectionsOf(groupId)),
      "connections.save": ({ groupId, id, draft }) => run(() => db.agents.saveConnection(groupId, id, draft)),
      "connections.delete": ({ id }) => run(() => db.agents.removeConnection(id)),
      "connections.rotateKey": ({ id }) => run(() => db.agents.rotateConnectionKey(id)),
      "connections.contacts": ({ roomId }) => run(() => db.agents.contactsIn(roomId)),
      "templates.list": (by) => run(() => db.templates.list(by)),
      "templates.get": ({ ref }) => run(() => db.templates.get(ref)),
      "templates.resolveGithub": ({ link }) => run(() => db.templates.resolveGithub(link)),
      "templates.import": (input) => run(() => db.templates.importFile(input)),
      "templates.draft": ({ botId, edits, forPublic }) => run(() => db.templates.draft(botId, edits, forPublic)),
      "templates.publish": ({ botId, edits, digest, listed }) =>
        run(() => db.templates.publish(botId, edits, digest, listed)),
      "templates.unpublish": ({ id }) => run(() => db.templates.unpublish(id)),
      "templates.unlist": ({ id, unlisted, author }) => run(() => db.templates.unlist(id, unlisted, author)),
      "templates.updateFor": ({ botId }) => run(() => db.templates.updateFor(botId)),
      "templates.applyUpdate": ({ botId, digest, fields, skills }) =>
        run(() => db.templates.applyUpdate(botId, digest, fields, skills)),
      "threads.setOwner": ({ rootMessageId, owner }) => run(() => db.agents.setOwner(rootMessageId, owner)),
    }),
  )

/** ChatRpcs over the same FakeDb: fake/chats.ts. */
export const fakeChatHandlers = (db: FakeDb) =>
  ChatRpcs.toLayer(
    ChatRpcs.of({
      "contacts.list": ({ query, offset, limit }) => run(() => db.contactsList(query, offset, limit)),
      "contacts.add": ({ personId, name }) => run(() => db.addContact(personId, name)),
      "contacts.remove": ({ personId }) => run(() => db.removeContact(personId)),
      "contacts.rename": ({ personId, name }) => run(() => db.renameContact(personId, name)),
      "privacy.get": () => run(() => db.myPrivacy),
      "privacy.set": ({ key, rule }) => run(() => db.setPrivacy(key, rule)),
      "privacy.setReadReceipts": ({ on }) => run(() => db.setReadReceipts(on)),
      "blocks.list": ({ offset, limit }) => run(() => db.blocksList(offset, limit)),
      "blocks.add": ({ personId }) => run(() => db.addBlock(personId)),
      "blocks.remove": ({ personId }) => run(() => db.removeBlock(personId)),
      "filter.list": () => run(() => db.filter.list()),
      "filter.add": ({ text }) => run(() => db.filter.add(text)),
      "filter.remove": ({ id }) => run(() => db.filter.remove(id)),
      "messages.searchAll": ({ query, before, limit }) => run(() => db.chats.searchAll(query, before ?? null, limit)),
      "chats.setLevel": ({ chat, level }) => run(() => db.chats.setLevel(chat, level)),
      "people.inviteCode": () => run(() => db.chats.inviteCode()),
      "people.resetInvite": () => run(() => db.chats.resetInvite()),
      "people.previewInvite": ({ code }) => run(() => db.chats.previewInvite(code)),
      "people.openInvite": ({ code }) => run(() => db.chats.openInvite(code)),
    }),
  )

/** ConsentRpcs over the same FakeDb: fake/consents.ts. */
export const fakeConsentHandlers = (db: FakeDb) =>
  ConsentRpcs.toLayer(
    ConsentRpcs.of({
      "consents.list": () => run(() => db.consents.list()),
      "consents.set": ({ target, companies, allow }) => run(() => db.consents.set(target, companies, allow)),
    }),
  )

/** ReportRpcs over the same FakeDb: fake/reports.ts. */
export const fakeReportHandlers = (db: FakeDb) => {
  const r = db.reports
  return ReportRpcs.toLayer(
    ReportRpcs.of({
      "reports.status": () => run(() => r.status()),
      "reports.changes": () =>
        Stream.callback<"changed">((queue) =>
          Effect.acquireRelease(
            Effect.sync(() => r.listen(() => Queue.offerUnsafe(queue, "changed"))),
            (off) => Effect.sync(off),
          ),
        ),
      "reports.preview": ({ target }) => run(() => r.preview(target)),
      "reports.send": ({ target, reason, note, earlier }) => run(() => r.send(target, reason, note, earlier)),
      "reports.mine": () => run(() => r.mine()),
      "reports.appeal": ({ decisionId, text }) => run(() => r.appeal(decisionId, text)),
      "reports.list": ({ closed, offset }) => run(() => r.list(closed, offset)),
      "reports.get": ({ id }) => run(() => r.get(id)),
      "reports.decide": ({ id, ...what }) => run(() => r.decide(id, what)),
      "reports.keep": ({ id, keep }) => run(() => r.keep(id, keep)),
      "reports.answerAppeal": ({ decisionId, accept, reply }) => run(() => r.answerAppeal(decisionId, accept, reply)),
      "reports.person": ({ personId }) => run(() => r.person(personId)),
      "reports.sanction": ({ personId, action, days, reason }) => run(() => r.sanction(personId, action, days, reason)),
      "reports.trusted": () => run(() => r.trusted()),
      "reports.setTrusted": ({ personId, on }) => run(() => r.setTrusted(personId, on)),
      "reports.inGroup": ({ groupId }) => run(() => r.inGroup(groupId)),
      "reports.decideInGroup": ({ id, action, reason }) => run(() => r.decideInGroup(id, action, reason)),
    }),
  )
}

/** SummaryRpcs (specs/bot-summaries/SPEC.md) over the same FakeDb: fake/summaries.ts. */
export const fakeSummaryHandlers = (db: FakeDb) => {
  const s = db.summaries
  return SummaryRpcs.toLayer(
    SummaryRpcs.of({
      "summaries.subscribe": () =>
        Stream.callback<SummaryEvent>((queue) =>
          Effect.acquireRelease(
            Effect.sync(() => s.listen((e) => Queue.offerUnsafe(queue, e))),
            (off) => Effect.sync(off),
          ),
        ),
      "summaries.nowLines": () => run(() => s.nowLines()),
      "privateMessages.list": ({ conversationId }) => run(() => s.list(conversationId)),
      "privateMessages.close": ({ id }) => run(() => s.close(id)),
      "privateMessages.ask": ({ conversationId, botId, clientId, text }) =>
        run(() => s.ask(conversationId, botId, clientId, text)),
      "summaries.groupSettings": ({ botId }) => run(() => s.groupSettings(botId)),
      "summaries.setGroupSettings": ({ botId, groupId, patch }) => run(() => s.setGroupSettings(botId, groupId, patch)),
      "summaries.mine": ({ groupId }) => run(() => s.mine(groupId)),
      "summaries.setMine": ({ groupId, patch }) => run(() => s.setMine(groupId, patch)),
      "readsForMe.get": () => run(() => s.readsForMe()),
      "readsForMe.set": (rule) => run(() => s.setReadsForMe(rule)),
      "readsForMe.readers": ({ conversationId }) => run(() => s.readers(conversationId)),
      "muteExceptions.get": ({ chat }) => run(() => s.muteExceptions(chat)),
      "muteExceptions.set": (exceptions) => run(() => s.setMuteExceptions(exceptions)),
      "dailyStory.get": () => run(() => s.dailyStory()),
      "dailyStory.viewed": () => run(() => s.viewDailyStory()),
      "dailyStory.settings": () => run(() => s.dailyStorySettings()),
      "dailyStory.setSettings": (settings) => run(() => s.setDailyStorySettings(settings)),
      "bots.channelPlaces": ({ botId }) => run(() => s.botChannelPlaces(botId)),
      "bots.setChannelPlace": ({ botId, channelId, patch }) => run(() => s.setBotChannelPlace(botId, channelId, patch)),
      "channelStories.list": () => run(() => s.channelStories()),
      "channelStories.viewed": ({ id }) => run(() => s.viewChannelStory(id)),
      "channelStories.delete": ({ id }) => run(() => s.deleteChannelStory(id)),
    }),
  )
}

/** PushRpcs (specs/bot-summaries/PUSH.md) over the same FakeDb: fake/push.ts. */
export const fakePushHandlers = (db: FakeDb) =>
  PushRpcs.toLayer(
    PushRpcs.of({
      "push.server": () => run(() => db.push.server),
      "push.register": ({ device }) => run(() => db.push.register(device)),
      "push.remove": ({ id }) => run(() => db.push.remove(id)),
      "push.devices": () => run(() => db.push.devices),
      "push.settings": () => run(() => db.push.settings),
      "push.setSettings": ({ patch }) => run(() => db.push.setSettings(patch)),
    }),
  )

export { FakeDb }
export { examplePolicies } from "./policies.ts"

/** The fake as a NawahClient. Signed in as Ali. */
export const layerFake = (db: FakeDb = new FakeDb()) =>
  Layer.effect(
    NawahClient,
    Effect.gen(function* () {
      const client = yield* RpcTest.makeClient(
        NawahRpcs.merge(AgentRpcs, SummaryRpcs, PushRpcs, ChatRpcs, ConsentRpcs, ReportRpcs),
        {
          flatten: true,
        },
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            fakeHandlers(db),
            fakeAgentHandlers(db),
            fakeSummaryHandlers(db),
            fakePushHandlers(db),
            fakeChatHandlers(db),
            fakeConsentHandlers(db),
            fakeReportHandlers(db),
          ),
        ),
      )
      let signedIn = db.options.signedOut !== true
      let needsSetup = db.options.needsSetup === true
      const refuse = (message: string, field?: AuthFailed["field"], status = 403) =>
        Effect.fail(authFailed({ message, status, field }))
      const silent = Effect.fail(new AuthFailed({ message: tClient("auth.err.unreachable"), code: "unreachable" }))
      const noAnswer = Effect.fail(new Offline({ message: tClient("auth.err.unreachable") }))
      /** What a signed-out page asks, unless the server is down. */
      const answer = <A>(f: () => A) => Effect.suspend(() => (db.options.down ? noAnswer : Effect.sync(f)))
      /** Lets someone in, or refuses in the server's own words: "123456" is the emailed code. */
      const enter = (o: { inviteCode?: string; emailCode?: string; setupCode?: string }, as: () => Person) =>
        Effect.suspend(() => {
          if (db.options.down) return silent
          if (o.setupCode === "wrong") return refuse("That setup code is wrong or was already used.", "setupCode")
          if (o.emailCode !== undefined && o.emailCode !== "123456")
            return refuse("That code is wrong or has expired. Ask for a new one.", "emailCode")
          if (o.setupCode !== undefined) needsSetup = false
          signedIn = true
          return Effect.succeed(as())
        })
      /** Accounts that exist: an email that starts with ali, sami, banned (who is) or out (who isn't in the workspace). Their password is
       *  anything that doesn't start with "wrong". */
      const known = (email: string) => /^(ali|sami|out|banned)/i.test(email.trim())
      const signIn: NawahClientShape["signIn"] = (input) =>
        Effect.suspend(() => {
          if (db.options.down) return silent
          if (!known(input.email) || /^wrong/i.test(input.password))
            return refuse("Wrong email or password", undefined, 401)
          if (/^banned/i.test(input.email.trim()) && db.reports.ban) {
            const ban = db.reports.ban
            return Effect.fail(authFailed({ message: "banned", status: 403, ban }))
          }
          const outside = db.serverRules.mode === "workspace" && /^out/i.test(input.email.trim())
          if (outside && !db.invites.has(input.inviteCode ?? ""))
            return refuse(
              "You're not in this workspace. Ask an admin for an invite link.",
              input.inviteCode === undefined ? undefined : "inviteCode",
            )
          return enter(input, me)
        })
      const signUp: NawahClientShape["signUp"] = (input) =>
        Effect.suspend(() => {
          if (db.options.down) return silent
          if (db.about.policiesVersion !== null && input.agreed?.version !== db.about.policiesVersion)
            return refuse(
              input.agreed
                ? "This server's Terms changed. Read them again, then agree."
                : "To make an account here, agree to the Terms and Community Rules. If you don't see them, update Nawah.",
            )
          if (known(input.email)) return refuse("That email already has an account. Sign in instead.", "email", 409)
          if ([...db.people.values()].some((p) => p.handle === input.handle))
            return refuse("That handle is taken. Try another.", "handle", 409)
          if (
            db.serverRules.signUp === "invite" &&
            !input.setupCode &&
            !input.emailCode &&
            !db.invites.has(input.inviteCode ?? "")
          )
            return refuse("This invite doesn't work. Ask for a new one.", "inviteCode")
          for (const field of ["displayName", "handle"] as const)
            try {
              db.filter.check(input[field])
            } catch {
              return refuse(FAILURES["against-rules"], field)
            }
          return enter(input, () => {
            const person = db.newAccount(input)
            if (input.inviteCode && db.invites.has(input.inviteCode)) db.join(input.inviteCode)
            return person
          })
        })
      const timer = setInterval(() => db.tickPresence(), 9000)
      // Time rules fire on their own, like the server's Presence timer.
      const rulesTimer = setInterval(() => db.statusRules.evaluate(), 20_000)
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          clearInterval(timer)
          clearInterval(rulesTimer)
        }),
      )
      const me = () => db.people.get(db.meId)!
      const summariesOn = () => db.serverRules.summaries !== "off"
      return {
        mode: "fake",
        serverUrl: "http://localhost:4410",
        restore: Effect.sync(() => (signedIn ? me() : null)),
        signIn,
        signUp,
        info: Effect.suspend(() =>
          db.options.down
            ? noAnswer
            : Effect.succeed({
                app: "nawah" as const,
                name: db.options.serverName ?? null,
                rules: db.serverRules,
                needsSetup,
                ...db.about,
              }),
        ),
        policy: (page, lang) =>
          answer(() => (db.options.policies ? policyDoc(page, db.options.policies, lang, db.policyNotice) : null)),
        emailCode: () => (db.options.down ? silent : Effect.void),
        resetPassword: ({ code }) => enter({ emailCode: code }, me),
        appealBan: ({ text }) => (db.options.down ? silent : Effect.sync(() => db.reports.appealBan(text))),
        invitePreview: (code) =>
          answer(() => {
            const card = db.groupLife.card(code)
            return card._tag === "Dead"
              ? null
              : {
                  title: card.group.name,
                  description: `Join this Group on Nawah · ${card.group.memberCount} members`,
                  image: null,
                }
          }),
        channelInvitePreview: (code) =>
          answer(() => {
            if (![...db.channels.codes.values()].includes(code)) return null
            const { channel } = db.channels.previewInvite(code)
            const parts = ["Join this channel on Nawah", `${channel.subscriberCount} subscribers`, channel.about]
            return { title: channel.name, description: parts.filter(Boolean).join(" · "), image: null }
          }),
        personInvitePreview: (code) =>
          answer(() => {
            const who = db.people.get(db.chats.invites.get(code) ?? "")
            return who ? { title: who.displayName, description: "Chat on Nawah", image: null } : null
          }),
        inviteCard: (code) => answer(() => db.groupLife.card(code)),
        signOut: Effect.sync(() => {
          signedIn = false
        }),
        deleteAccount: ({ password, email }) =>
          Effect.suspend(() => {
            if (db.options.down || !db.trouble.online) return silent
            if (/^wrong/i.test(password) || (email !== undefined && !known(email)))
              return refuse("Wrong email or password", undefined, 401)
            if (email === undefined && db.deletionPlan().handOver.length > 0)
              return refuse("Choose a new owner for your Groups and Channels first", undefined, 409)
            signedIn = false
            return Effect.void
          }),
        call: db.trouble.through(guardSummaries(summariesOn, db.reports.guard(client as unknown as Call))),
        upload: (file, meta, onProgress) =>
          slowly(db.trouble, onProgress).pipe(
            Effect.andThen(Effect.tryPromise({ try: () => fileUrl(file), catch: toApiError })),
            Effect.flatMap((url) =>
              run((): Media => db.addMedia(meta, file.type || "application/octet-stream", file.size, url)),
            ),
            Effect.tap(() => Effect.sync(() => onProgress?.(1))),
          ),
        mediaUrl: (mediaId) =>
          Effect.suspend(() => {
            const found = db.media.get(mediaId)
            return found ? Effect.succeed(found.url) : Effect.fail(new NotFound({ what: "media", id: mediaId }))
          }),
        live: Stream.concat(
          Stream.suspend(() => Stream.make({ _tag: db.trouble.online ? "Connected" : "Disconnected" } as const)),
          client("events.subscribe", undefined).pipe(
            Stream.map((event) => ({ _tag: "Event", event }) as const),
            Stream.merge(
              Stream.callback<{ readonly _tag: "Connected" | "Disconnected" }>((queue) =>
                Effect.acquireRelease(
                  Effect.sync(() =>
                    db.onPlug((on) => Queue.offerUnsafe(queue, { _tag: on ? "Connected" : "Disconnected" })),
                  ),
                  (off) => Effect.sync(off),
                ),
              ),
            ),
            Stream.merge(
              client("stickers.changes", undefined).pipe(Stream.map(() => ({ _tag: "StickersChanged" }) as const)),
            ),
            Stream.merge(
              client("reports.changes", undefined).pipe(Stream.map(() => ({ _tag: "ReportsChanged" }) as const)),
            ),
            Stream.merge(
              Stream.callback<LiveSignal>((queue) =>
                Effect.acquireRelease(
                  Effect.sync(() => db.trouble.onEnd(() => Queue.offerUnsafe(queue, { _tag: "Ended" }))),
                  (off) => Effect.sync(off),
                ),
              ),
            ),
            // The connection is lost once everything is on screen, or whenever a test says so.
            Stream.merge(
              Stream.callback<LiveSignal>((queue) =>
                Effect.acquireRelease(
                  Effect.sync(() =>
                    db.trouble.listen((online) =>
                      Queue.offerUnsafe(queue, { _tag: online ? "Connected" : "Disconnected" }),
                    ),
                  ),
                  (off) => Effect.sync(off),
                ),
              ),
            ),
            Stream.orDie,
          ),
        ),
        summaries: Stream.suspend(() =>
          summariesOn()
            ? Stream.merge(
                Stream.succeed<SummarySignal>({ _tag: "Subscribed" }),
                client("summaries.subscribe", undefined).pipe(
                  Stream.map((event): SummarySignal => ({ _tag: "Event", event })),
                  Stream.orDie,
                ),
              )
            : Stream.empty,
        ),
      } satisfies NawahClientShape
    }),
  )

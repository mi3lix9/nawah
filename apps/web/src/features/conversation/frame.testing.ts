// Fixtures for the Room page frame tests: a Group "Team" with room #founders, four people and a Bot.
import type { BotWithStatus, Message as ChatMessage, PersonWithStatus, Presence } from "@nawah/contracts"
import { initialModel, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { permitted } from "../../app/permissions.testing.ts"

export const props = {
  sessionId: "s1",
  theme: "system",
  listWidth: 340,
  windowWidth: 1600,
  mobile: false,
  t3: false,
} as const
export const route = AppRoute.Room({ params: { groupId: "g1", roomId: "r1" } })

const person = (id: string, name: string, presence: Presence, custom: { emoji: string; text: string } | null = null) =>
  ({
    person: {
      id,
      handle: name.toLowerCase(),
      displayName: name,
      avatarColor: "#0f766e",
      photoUpdatedAt: null,
      createdAt: 0,
    },
    status: { presence, dnd: false, custom: custom && { ...custom, clearAt: null } },
  }) as unknown as PersonWithStatus

export const ali = person("p_ali", "Ali", "online")
export const ben = person("p_ben", "Ben", "offline")
export const cy = person("p_cy", "Cy", "away", { emoji: "🚀", text: "Shipping" })
export const dee = person("p_dee", "Dee", "offline")
export const atlas = {
  bot: { id: "b_atlas", handle: "atlas", displayName: "Atlas", ownerId: "p_ali", photoUpdatedAt: null },
  status: { botId: "b_atlas", state: "off", detail: null },
} as unknown as BotWithStatus

export const msg = (
  o: { readonly id: string; readonly seq: number } & { readonly [K in keyof ChatMessage]?: unknown },
) =>
  ({
    conversationId: "c1",
    authorId: "p_ali",
    kind: "text",
    body: "hi",
    ref: null,
    threadRootId: null,
    threadTitle: null,
    alsoSentToRoom: false,
    replyTo: null,
    mentions: [],
    reactions: [],
    replyCount: 0,
    lastReplyAt: null,
    botTurnId: null,
    streaming: false,
    editedAt: null,
    deletedAt: null,
    createdAt: 0,
    ...o,
  }) as unknown as ChatMessage

/** Signed in, #founders open with `messages` loaded. */
export const inRoom = (
  o: {
    readonly ui?: Partial<Model["ui"]>
    readonly messages?: ReadonlyArray<ChatMessage>
    readonly windowWidth?: number
    readonly mobile?: boolean
  } = {},
): Model => {
  const m = initialModel({
    ...props,
    route,
    windowWidth: o.windowWidth ?? props.windowWidth,
    mobile: o.mobile ?? false,
  })
  return {
    ...m,
    boot: "signed-in",
    connection: "online",
    store: {
      ...m.store,
      me: ali,
      groups: permitted({
        g1: {
          group: { id: "g1", name: "Team", ownerId: "p_ali", photoUpdatedAt: null, createdAt: 0 },
          sections: [],
          rooms: [
            {
              room: {
                id: "r1",
                groupId: "g1",
                sectionId: null,
                conversationId: "c1",
                name: "founders",
                topic: null,
                position: 0,
                kind: "chat",
              },
              unread: false,
              mentioned: false,
            },
            {
              room: {
                id: "r2",
                groupId: "g1",
                sectionId: null,
                conversationId: "c2",
                name: "random",
                topic: null,
                position: 1,
                kind: "chat",
              },
              unread: false,
              mentioned: false,
            },
          ],
          members: [
            { groupId: "g1", memberId: "p_ali", role: "owner", joinedAt: 0 },
            { groupId: "g1", memberId: "p_ben", role: "admin", joinedAt: 0 },
            { groupId: "g1", memberId: "p_cy", role: "member", joinedAt: 0 },
            { groupId: "g1", memberId: "p_dee", role: "member", joinedAt: 0 },
          ],
          me: { groupId: "g1", memberId: "p_ali", role: "owner", joinedAt: 0 },
        } as never,
      }),
      conversations: {
        c1: {
          conversation: { id: "c1", kind: "room", roomId: "r1", groupId: "g1", botId: null, createdAt: 0 },
          members: { people: [dee, cy, ben, ali], bots: [atlas], guests: [], former: [] },
          lastReadSeq: 0,
          receipts: [],
        } as never,
      },
      messages: { c1: o.messages ?? [msg({ id: "m1", seq: 1 })] },
    },
    ui: { ...m.ui, ...o.ui },
  }
}

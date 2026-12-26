// New Bot for views on any platform (specs/bot-model/SPEC.md §2, §3): what the form still needs, what a computer can
// hold, and making the Bot.
import {
  type Bot,
  type BotAvatar,
  type BotKind,
  CAPABILITY_BOT_RECIPES,
  type Connector,
  type GroupId,
  type ModelSelection,
  type RuntimeMode,
  type T3Model,
  type TemplatePreview,
} from "@nawah/contracts"
import { Effect } from "effect"
import { defaultAutomationTarget, kindFields } from "./botKinds.ts"
import { isBotHandle } from "./forms.ts"
import type { Call, ClientFailure } from "./NawahClient.ts"
import { modeThatRuns } from "./botModel.ts"
import { cappedMode, type Ruled } from "./serverRules.ts"
import type { Store } from "./store.ts"
import { computerFits, loadTemplate, newBotFromTemplate } from "./templates.ts"

export interface NewBotForm {
  readonly kind: BotKind
  readonly homeGroupId: GroupId | null
  readonly connectorId: string | null
  /** Its own folder there, or a project. */
  readonly place: "own" | "project"
  readonly projectId: string | null
  readonly displayName: string
  readonly handle: string
  readonly soul: string
  readonly instructions: string
  readonly runtimeMode: RuntimeMode
  readonly model: ModelSelection | null
  /** Its character; null: a photo, or the Bot icon. */
  readonly avatar: BotAvatar | null
}

export const EMPTY_NEW_BOT: NewBotForm = {
  kind: "me",
  homeGroupId: null,
  connectorId: null,
  place: "own",
  projectId: null,
  displayName: "",
  handle: "",
  soul: "",
  instructions: "",
  runtimeMode: "auto",
  model: null,
  avatar: null,
}

/** Where on this computer the Bot can work, and why its own folder can't be. */
export const placesOn = (
  computer: Pick<Connector, "capabilities">,
  template: TemplatePreview | null,
): { readonly own: boolean; readonly project: boolean } => ({
  own:
    computer.capabilities.includes(CAPABILITY_BOT_RECIPES) && (template === null || computerFits(template, computer)),
  project: !template?.needsOwnFolder,
})

/** The first thing the form still needs, in the order it asks; null when the Bot can be made. */
export const newBotGap = (
  form: NewBotForm,
  computer: Pick<Connector, "capabilities"> | null,
  template: TemplatePreview | null,
): "group" | "computer" | "place" | "project" | "name" | "handle" | null => {
  if (kindFields(form.kind, form.homeGroupId) === null) return "group"
  if (computer === null) return "computer"
  if (!placesOn(computer, template)[form.place]) return "place"
  if (form.place === "project" && form.projectId === null) return "project"
  if (form.displayName.trim() === "") return "name"
  return isBotHandle(form.handle) ? null : "handle"
}

/**
 * The mode a new Bot is stored with, which is what its owner chose, up to the server's highest, and the one that runs
 * on the model picked. They differ where the model lacks the choice: another model, now or later, runs the choice.
 */
export const newBotModes = (
  store: Ruled,
  chosen: RuntimeMode,
  model: T3Model | undefined,
): { readonly stored: RuntimeMode; readonly runs: RuntimeMode } => {
  const stored = cappedMode(store, chosen)
  return { stored, runs: modeThatRuns(store, stored, model) }
}

/** Makes it. Only a form without a gap is sent. */
export const createBot = (
  call: Call,
  form: NewBotForm,
  template: TemplatePreview | null,
  timeZone: string,
): Effect.Effect<Bot, ClientFailure> => {
  const from = template && newBotFromTemplate(template, timeZone)
  return call("bots.create", {
    ...kindFields(form.kind, form.homeGroupId),
    connectorId: form.connectorId as never,
    t3ProjectId: form.place === "own" ? null : (form.projectId as never),
    handle: form.handle,
    displayName: form.displayName.trim(),
    replyIn: "mention",
    runtimeMode: form.runtimeMode,
    model: form.model,
    ...(form.avatar ? { avatar: form.avatar } : {}),
    // A template brings its own soul and instructions.
    ...(from
      ? { ...from.create, chatMode: from.chatMode }
      : { chatMode: "threads", soul: form.soul, instructions: form.instructions }),
  })
}

/** After a Bot couldn't be made from it: the template as it is now when that isn't what was shown, else null. */
export const templateChangedTo = (call: Call, shown: TemplatePreview): Effect.Effect<TemplatePreview | null> =>
  shown.ref._tag === "file"
    ? Effect.succeed(null)
    : loadTemplate(call, shown.ref).pipe(
        Effect.map((now) => (now.digest !== shown.digest || now.status.blocked !== shown.status.blocked ? now : null)),
        Effect.orElseSucceed(() => null),
      )

/** A Group Bot's first room, where its maker goes; null while the Group isn't loaded. */
export const firstRoomOf = (
  store: Store,
  bot: Bot,
): { readonly groupId: string; readonly roomId: string; readonly conversationId: string } | null => {
  const target = defaultAutomationTarget(store, bot)
  if (bot.homeGroupId === null || target?._tag !== "conversation") return null
  const room = store.groups[bot.homeGroupId]?.rooms.find((r) => r.room.conversationId === target.conversationId)?.room
  return room ? { groupId: bot.homeGroupId, roomId: room.id, conversationId: room.conversationId } : null
}

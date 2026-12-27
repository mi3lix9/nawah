// A read the server never answers fails after a while, so its screen says so and offers Try again instead of showing
// grey shapes for ever. What changes something isn't given up on: it may have been done.
import { type ApiTag, type Call, type ClientFailure, Offline } from "@nawah/client"
import { Effect } from "effect"
import { t } from "../i18n.ts"

export const PATIENCE = 15_000
/** What waits for a Bot's computer, or for GitHub: the server gives those up to a minute itself. */
const LONG = 75_000

const FAR: ReadonlySet<ApiTag> = new Set<ApiTag>([
  "bots.skills",
  "connectors.models",
  "connectors.projects",
  "templates.draft",
  "templates.resolveGithub",
])

/** Reads, by what their names end in; the last are a link made on the way, which harms nobody when it is made twice. */
const READ =
  /\.(get|list|mine|members|memberPage|deleted|bans|invites|systemMessages|posts|prefs|saved|savedIds|sessions|pinned|receipts|search|searchAll|shared|settings|groupSettings|nowLines|devices|server|readers|profile|archive|feed|viewers|library|pack|inConversation|updateFor|pending|rules|roster|notes|activity|inGroup|runs|channelPlaces|grants|guests|kindChanges|places|requests|myRunner|links|resolve|subscribers|previewInvite|contacts|inviteCode|createLink|createInvite)$/

const gaveUp = () => Effect.fail(new Offline({ message: t("fail.unreachable") }))

export const within = <A, E>(effect: Effect.Effect<A, E>, ms: number): Effect.Effect<A, E | ClientFailure> =>
  Effect.timeoutOrElse(effect, { duration: ms, orElse: gaveUp })

export const patient = (call: Call, ms: number = PATIENCE): Call =>
  ((tag: ApiTag, payload: never) =>
    FAR.has(tag)
      ? within(call(tag, payload), Math.max(ms, LONG))
      : READ.test(tag)
        ? within(call(tag, payload), ms)
        : call(tag, payload)) as Call

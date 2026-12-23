// "Share as a template": what is shared, or saved as a file, is what its owner had on screen. A draft comes from the
// Bot as it is now, which another device may have changed: whatever is different without the owner's doing is shown
// first, and they press again.
import type { BotId, SharedTemplate, TemplateDraft, TemplateEdits } from "@nawah/contracts"
import { Effect } from "effect"
import type { Call, ClientFailure } from "./NawahClient.ts"
import { canShareDraft, loadTemplateDraft, shareTemplate } from "./templates.ts"
import { changedSinceShared } from "./templateText.ts"

/** Parts of a template by name, and skills by theirs. */
export type ChangedParts = ReturnType<typeof changedSinceShared>
export const NO_CHANGES: ChangedParts = { fields: [], skills: [] }
export const anyChanged = (c: ChangedParts): boolean => c.fields.length + c.skills.length > 0

/** The draft on screen, with the edits it was made with. */
export interface ShownDraft {
  readonly draft: TemplateDraft
  readonly edits: TemplateEdits
  readonly forPublic: boolean
}

const editKeys = (a: TemplateEdits, b: TemplateEdits) =>
  ([...new Set([...Object.keys(a), ...Object.keys(b)])] as Array<keyof TemplateEdits>).filter(
    (key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]),
  )

/** The draft on screen was made with exactly these edits. */
export const isDraftOf = (shown: ShownDraft, edits: TemplateEdits, forPublic: boolean): boolean =>
  shown.forPublic === forPublic && editKeys(shown.edits, edits).length === 0

/** What is different in `next` that the owner's own edits don't explain. */
export const movedParts = (shown: ShownDraft, next: ShownDraft): ChangedParts => {
  const [from, to] = [shown.draft.package, next.draft.package]
  if (to === null) return NO_CHANGES
  // There was nothing to read before.
  if (from === null) return { fields: ["soul", "instructions"], skills: [] }
  const { fields, skills } = changedSinceShared(from, to)
  const mine = new Set<string>(
    editKeys(shown.edits, next.edits).map((key) => (key === "licenseText" ? "license" : key)),
  )
  const before = shown.edits.skills ?? []
  const after = next.edits.skills ?? []
  return {
    fields: fields.filter(
      (field) =>
        !mine.has(field) ||
        // Which automations go is mine; what one that stays says isn't.
        (field === "automations" &&
          to.automations.some((a) =>
            from.automations.some((b) => b.name === a.name && JSON.stringify(b) !== JSON.stringify(a)),
          )),
    ),
    // One switched on or off is mine; one that stayed on and has other text isn't.
    skills: skills.filter((name) => before.includes(name as never) && after.includes(name as never)),
  }
}

export const loadShownDraft = (
  call: Call,
  botId: BotId,
  edits: TemplateEdits,
  forPublic: boolean,
): Effect.Effect<ShownDraft, ClientFailure> =>
  Effect.map(loadTemplateDraft(call, botId, edits, forPublic), (draft) => ({ draft, edits, forPublic }))

/** The draft for `edits`: the one on screen when it is theirs, else a new one with what else is different in it. */
export const draftFor = (
  call: Call,
  botId: BotId,
  shown: ShownDraft,
  edits: TemplateEdits,
  forPublic: boolean,
): Effect.Effect<{ readonly shown: ShownDraft; readonly moved: ChangedParts }, ClientFailure> =>
  isDraftOf(shown, edits, forPublic)
    ? Effect.succeed({ shown, moved: NO_CHANGES })
    : Effect.map(loadShownDraft(call, botId, edits, forPublic), (next) => ({
        shown: next,
        moved: movedParts(shown, next),
      }))

/**
 * Shares the draft on screen, by its own digest. `shared` is null when nothing was: the owner has to look first, at
 * what `moved`, or at the draft's errors.
 */
export const shareShown = (
  call: Call,
  botId: BotId,
  shown: ShownDraft,
  edits: TemplateEdits,
  listed: boolean,
): Effect.Effect<
  { readonly shown: ShownDraft; readonly moved: ChangedParts; readonly shared: SharedTemplate | null },
  ClientFailure
> =>
  Effect.gen(function* () {
    const now = yield* draftFor(call, botId, shown, edits, false)
    const { draft } = now.shown
    if (anyChanged(now.moved) || draft.digest === null || !canShareDraft(draft)) return { ...now, shared: null }
    return yield* shareTemplate(call, botId, { ...draft, digest: draft.digest }, edits, listed).pipe(
      Effect.map((shared) => ({ shown: { ...now.shown, draft: { ...draft, shared } }, moved: NO_CHANGES, shared })),
      // The Bot isn't what the draft showed any more: the server refused it.
      Effect.catchTag("Conflict", (refused) =>
        Effect.gen(function* () {
          const next = yield* loadShownDraft(call, botId, edits, false)
          const moved = movedParts(now.shown, next)
          return next.draft.digest === draft.digest ? yield* Effect.fail(refused) : { shown: next, moved, shared: null }
        }),
      ),
    )
  })

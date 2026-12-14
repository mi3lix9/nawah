import { Effect } from "effect"
import type {
  AlreadyProcessingMessage,
  EntityNotAssignedToRunner,
  MailboxFull,
  PersistenceError,
} from "effect/cluster/ClusterError"

/** Cluster delivery failures are our bug, not the caller's: they become defects. */
type ClusterError = MailboxFull | AlreadyProcessingMessage | PersistenceError | EntityNotAssignedToRunner
const CLUSTER_TAGS = new Set([
  "MailboxFull",
  "AlreadyProcessingMessage",
  "PersistenceError",
  "EntityNotAssignedToRunner",
])

export const dieCluster = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.catch(self, (e) => (CLUSTER_TAGS.has(e._tag) ? Effect.die(e) : Effect.fail(e as Exclude<E, ClusterError>)))

#!/usr/bin/env bun
import "./requireNode.ts"
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect } from "effect"
import { cli } from "./cli.ts"

/** Errors the connector raises on purpose are one line for the user, not a stack trace. */
const userFacing = (e: unknown): e is { _tag: string; message: string; exitCode?: number } =>
  typeof e === "object" &&
  e !== null &&
  "message" in e &&
  "_tag" in e &&
  ["ClaimError", "DiscoverError", "ConfigError", "CliError", "T3Error"].includes(String(e._tag))

cli.pipe(
  Effect.catch((e) =>
    userFacing(e)
      ? Console.error(e.message).pipe(Effect.andThen(Effect.sync(() => void (process.exitCode = e.exitCode ?? 1))))
      : Effect.fail(e),
  ),
  Effect.provide(BunServices.layer),
  BunRuntime.runMain,
)

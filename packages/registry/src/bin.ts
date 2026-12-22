#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect } from "effect"
import { cli } from "./cli.ts"

cli.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)

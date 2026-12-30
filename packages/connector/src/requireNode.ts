import { nodeTooOld } from "./nodeVersion.ts"

// Imported first by bin.ts: npx only warns about `engines`, and an old Node would then fail with a stack trace.
const why = nodeTooOld(process.versions.node)
if (why !== null) {
  console.error(why)
  process.exit(1)
}

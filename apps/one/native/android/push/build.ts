// `bun apps/one/native/android/push/build.ts`: makes nawah-push.aar from the source and the manifest beside it. One
// compiles an app's own Java without its host's classes, which this needs, so the archive is built here and kept in Git.
// Run it after changing either file, or One's version. tests: scripts/qa/pushArchive.test.ts.
import { $ } from "bun"
import { existsSync } from "node:fs"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"

const ICON = "nawah_push.png"
export const SOURCES = ["NawahPushService.java", "AndroidManifest.xml", ICON]
export const ARCHIVE = join(import.meta.dir, "nawah-push.aar")

/** What the archive was made from; kept inside it. */
export const sourceHash = async () => {
  const hash = new Bun.CryptoHasher("sha256")
  for (const file of SOURCES) hash.update(await Bun.file(join(import.meta.dir, file)).bytes())
  return hash.digest("hex")
}

/** The one One links (`androidLinkedServices` in its host-apk.ts). */
const FIREBASE =
  "https://dl.google.com/dl/android/maven2/com/google/firebase/firebase-messaging/25.0.1/firebase-messaging-25.0.1.aar"

const build = async () => {
  const sdk = process.env.ANDROID_HOME ?? join(homedir(), "Android/Sdk")
  const platform = (await readdir(join(sdk, "platforms"))).toSorted().at(-1)
  const { sourceCommit } = await Bun.file(join(import.meta.dir, "../../../node_modules/one/native-release.json")).json()
  const runtime = join(homedir(), ".one/native/installed", sourceCommit, "node_modules/@one/runtime-android-arm64")
  if (!existsSync(runtime)) throw new Error("Build the Android app once first: that downloads One's Android runtime")
  const work = await mkdtemp(join(tmpdir(), "nawah-push-"))
  try {
    await Bun.write(join(work, "firebase.aar"), await fetch(FIREBASE))
    await $`unzip -q firebase.aar classes.jar -d firebase`.cwd(work)
    // Its classes build on Google's basement, which the runtime has.
    const basement = (await readdir(runtime)).find((f) => f.includes("-play-services-basement-"))!
    await $`unzip -q ${join(runtime, basement)} classes.jar -d basement`.cwd(work)
    const path = [
      join(sdk, "platforms", platform!, "android.jar"),
      join(runtime, "12-host.jar"),
      join(work, "firebase/classes.jar"),
      join(work, "basement/classes.jar"),
    ].join(":")
    const source = join(import.meta.dir, SOURCES[0]!)
    await $`javac -nowarn -source 8 -target 8 -cp ${path} -d classes ${source}`.cwd(work)
    // One date for all, so the same source always makes the same archive.
    const date = "--date=2026-01-01T00:00:00Z"
    await $`jar --create --file classes.jar --no-manifest ${date} -C classes .`.cwd(work)
    await $`cp ${join(import.meta.dir, SOURCES[1]!)} AndroidManifest.xml`.cwd(work)
    await $`mkdir -p res/drawable-nodpi`.cwd(work)
    await $`cp ${join(import.meta.dir, ICON)} res/drawable-nodpi/${ICON}`.cwd(work)
    await Bun.write(join(work, "R.txt"), "int drawable nawah_push 0x0\n")
    await Bun.write(join(work, "source.sha256"), await sourceHash())
    await $`jar --create --file ${ARCHIVE} --no-manifest ${date} AndroidManifest.xml classes.jar R.txt res source.sha256`.cwd(
      work,
    )
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

if (import.meta.main) await build()

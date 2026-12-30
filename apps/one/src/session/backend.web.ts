// Web (native: backend.ts): `?fake=1` (or ONE_PUBLIC_NAWAH_FAKE=1) runs the in-memory backend, `?nobucket` plays a server without S3_*. `?big`: a Group
// of 1,248 Members; `?as=member`: no role in my Groups; `?fail=` and `?wait=` with names of calls: they fail, or never answer; `?offline`: the connection is lost.
// More of that server: `&guest` (somebody else runs it), `&nopush` (it sends no notifications), `&blocked=1000`, `&workspace`, `&rules={"signUp":"closed"}`
// (any ServerRules), `&name=Acme`, `&signedout`, `&setup`, `&fresh` (an account made a moment ago), `&down` (no answer),
// `&pick` (the app lets me choose the server, as on a phone).
// `&policies` (it says who runs it), `&policies={"country":null}` (any of `PolicyFacts`), `&mustagree` (I have yet to agree),
// `&changes=2099-01-31` (they change that day).
// `&reports=none|empty|suspended`: nobody answers them, none yet, or my own account is suspended. Signing in as banned@… shows a ban.
// `&chats=many|long|one|none`, `&net=down|slow|error`, `&asks` (a stranger asks to chat).
// `&friends`: a few Contacts. `&nochannels`: I'm in none.
// `&shared=12`: that many photos, and files, links and voice messages, from Hussein. `&crowd=1200`: that many contacts and posts.
// `&long=10000`: a Chat of that many messages. `&unasked`: I haven't answered yet for the Bots of my Group.
// Real mode talks to ONE_PUBLIC_NAWAH_URL, else this origin (apps/web/src/main.ts, platform/serverUrl.ts).
// The server is fixed here: no picker on the web.
import { layerReal } from "@nawah/client"
import { OPEN_RULES, ServerRules, WORKSPACE_RULES } from "@nawah/contracts"
import { type Layer, Schema } from "effect"
import { demo, type Server } from "./server.ts"
import { localTokens } from "./storage.ts"

/** `value` as a server URL without a trailing slash, or null when it isn't one with a host (e.g. "https://"). */
export const parseServerUrl = (value: string | undefined): string | null => {
  try {
    return value && new URL(value).host ? value.replace(/\/+$/, "") : null
  } catch {
    return null
  }
}

const query = new URLSearchParams(location.search)
const fake = query.has("fake") || process.env.ONE_PUBLIC_NAWAH_FAKE === "1"

/** The simulated server's rules, from the query. */
const fakeRules = () =>
  Schema.decodeUnknownSync(ServerRules)({
    ...(query.has("workspace") ? WORKSPACE_RULES : OPEN_RULES),
    ...(JSON.parse(query.get("rules") ?? "{}") as object),
  })

export const pickable = fake && query.has("pick")

/** The server sheet never shows on the web (its server is the page origin); `?fake=1` is the web's demo. */
export const demoAllowed = false

export const savedServer = (): Server | null =>
  fake ? demo : { kind: "real", url: parseServerUrl(process.env.ONE_PUBLIC_NAWAH_URL) ?? location.origin, name: null }

export const saveServer = (_: Server) => {}

// Only the fake is a dynamic import, so it stays out of the production bundle unless the flag is set.
export const backend = (s: Server): Promise<Layer.Layer<never>> =>
  s.kind === "demo"
    ? import("@nawah/client/fake").then((m) => {
        const db = new m.FakeDb(Date.now, {
          photoBucket: !query.has("nobucket"),
          rules: fakeRules(),
          signedOut: query.has("signedout") || query.has("setup"),
          needsSetup: query.has("setup"),
          longChat: Number(query.get("long")) || 0,
          push: !query.has("nopush"),
          owner: !query.has("guest"),
          blocked: Number(query.get("blocked") ?? 0),
          ...(query.has("chats") ? { chats: query.get("chats") as "many" } : {}),
          big: query.has("big"),
          member: query.get("as") === "member",
          fresh: query.has("fresh"),
          down: query.has("down"),
          ...(query.has("policies")
            ? { policies: { ...m.examplePolicies, ...(JSON.parse(query.get("policies") || "{}") as object) } }
            : {}),
          ...(query.has("changes")
            ? {
                policyNotice: {
                  from: query.get("changes")!,
                  en: "We will keep backups for 30 days instead of 14.",
                  ar: "سنحتفظ بالنسخ الاحتياطية 30 يومًا بدلًا من 14.",
                },
              }
            : {}),
          mustAgree: query.has("mustagree"),
          ...(query.has("reports") ? { reports: query.get("reports") as "none" } : {}),
          ...(query.has("name") ? { serverName: query.get("name")! } : {}),
        })
        // Somebody I don't know asks to chat.
        if (query.has("asks"))
          db.receiveRequest("p_mahdi", "Hi Ali, Hassan gave me your name. Can I ask about the book club?")
        // The same with a photo, and one with a link.
        if (query.get("asks") === "photo") {
          db.receiveRequest("p_omar", "Is this your car? I took a photo.", true)
          db.receiveRequest("p_mama", "Look at [this](https://prizes.example/claim) or https://prizes.example/now")
        }
        if (query.has("blocks")) db.blockSomeone()
        const net = query.get("net")
        if (net === "down") db.trouble.setOnline(false)
        if (net === "slow" || net === "error") db.trouble.all = net
        for (const tag of query.get("wait")?.split(",") ?? []) db.trouble.hold.add(tag)
        for (const tag of query.get("fail")?.split(",") ?? []) db.trouble.fail.add(tag)
        if (query.has("offline")) setTimeout(() => db.trouble.setOnline(false), 1000)
        if (query.has("nochannels")) for (const m of db.channels.members.values()) m.delete(db.meId)
        if (query.has("friends")) db.friends()
        if (!query.has("unasked")) db.answerForGroups()
        if (query.has("shared")) db.shareMedia(Number(query.get("shared")) || 12)
        if (query.has("crowd")) db.crowd(Number(query.get("crowd")))
        // For demos and checks, from the console: `nawahFake.templates.release(…)`, `.takeDown(…)`.
        Object.assign(globalThis, { nawahFake: db })
        return m.layerFake(db) as Layer.Layer<never>
      })
    : Promise.resolve(layerReal(s.url, localTokens) as Layer.Layer<never>)

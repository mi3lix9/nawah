import { BunHttpServer, BunRuntime } from "@effect/platform-bun"
import { Effect, Layer, Schema } from "effect"
import { HttpRouter } from "effect/http"
import { makeAppLayer } from "../src/AppLayer.ts"
import { AuthRoutes } from "../src/auth/routes.ts"
import { dbLayer } from "../src/db/Db.ts"
import { InfoRoutes } from "../src/info/routes.ts"
import { MediaRoutes } from "../src/media/routes.ts"
import { testKeys } from "../src/push/fixtures.ts"
import { PushHttp } from "../src/push/PushHttp.ts"
import { PushRelayRoutes } from "../src/push/relayRoutes.ts"
import { RpcRoute } from "../src/rpc/route.ts"

// A server whose "Google" is the Android emulator (docs/09-testing.md): it hands each message to the app as Google's
// service does, which only `adb root` may. For trying notifications without a Firebase project; never for real use.
// `--relay <origin>`: it has no keys, and tells the app to come through that relay: a second one of these, on another
// PORT and DATABASE_URL.

const PORT = Number(process.env.PORT ?? 4420)
const PACKAGE = "app.nawah.one"
const relay = process.argv.includes("--relay") ? process.argv.at(-1)! : null

const Fcm = Schema.fromJsonString(
  Schema.Struct({
    message: Schema.Struct({ token: Schema.String, data: Schema.Record(Schema.String, Schema.String) }),
  }),
)
const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`

const emulator = Layer.succeed(
  PushHttp,
  PushHttp.of({
    postApple: () => Effect.die("no iPhone here"),
    post: ({ url, body }) =>
      Effect.promise(async () => {
        const ok = { status: 200, retryAfter: null, body: "{}" }
        if (url.host === "oauth2.googleapis.com")
          return { ...ok, body: JSON.stringify({ access_token: "made-up", expires_in: 3600 }) }
        const { message } = Schema.decodeUnknownSync(Fcm)(body)
        const extras = { "google.message_id": crypto.randomUUID(), from: "123456789012", ...message.data }
        const command = [
          "am broadcast -a com.google.android.c2dm.intent.RECEIVE",
          `-n ${PACKAGE}/com.google.firebase.iid.FirebaseInstanceIdReceiver`,
          ...Object.entries(extras).map(([k, v]) => `--es ${quote(k)} ${quote(v)}`),
        ].join(" ")
        // `-e`: only ever an emulator, whatever phone is plugged in.
        const out = await Bun.$`adb -e shell ${command}`.nothrow().text()
        console.log(`→ ${message.token}: ${JSON.stringify(message.data)}\n  ${out.trim().split("\n").at(-1)}`)
        return ok
      }),
  }),
)

const Server = Layer.unwrap(
  Effect.gen(function* () {
    const keys = yield* Effect.promise(testKeys)
    const push = {
      ...keys,
      web: null,
      apns: null,
      fcm: relay === null ? keys.fcm : null,
      // On http only the app uses it: a server refuses to call such an address, so ask the relay by hand.
      relay,
      runRelay: relay === null,
      worker: true,
    }
    const app = makeAppLayer(dbLayer(process.env.DATABASE_URL ?? "postgres://nawah:nawah@localhost:5433/nawah"), {
      push,
      pushHttp: emulator,
    })
    return HttpRouter.serve(Layer.mergeAll(AuthRoutes, RpcRoute, InfoRoutes, MediaRoutes, PushRelayRoutes)).pipe(
      Layer.provide(BunHttpServer.layer({ port: PORT, gracefulShutdownTimeout: "1 second" })),
      Layer.provide(app),
    )
  }),
)

BunRuntime.runMain(Layer.launch(Server))

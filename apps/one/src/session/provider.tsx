// One account per device, like apps/web: restore the stored session, else the auth screen; sign-in starts the
// live session. The client runtime lives as long as the app (the fake keeps its signed-in flag in it).
import { type AuthFailed, NawahClient, type NawahClientShape, type SignIn, type SignUp } from "@nawah/client"
import type { EmailCodePurpose, Person, ServerInfo } from "@nawah/contracts"
import { Cause, Effect, Exit, ManagedRuntime, Option } from "effect"
import { createContext, type ReactNode, use, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { t } from "../i18n.ts"
import { backend, pickable, savedServer, saveServer } from "./backend.ts"
import type { Server } from "./server.ts"
import { knownInfo, rememberInfo } from "./serverInfo.ts"
import { makeSession, type Session, type SessionState } from "./session.ts"
import { writeToken } from "./storage.ts"

type Runtime = ManagedRuntime.ManagedRuntime<never, never>
export type Boot = "checking" | "signed-out" | "signed-in"

export interface Auth {
  readonly boot: Boot
  /** Why the last session ended ("Your session ended…"), for the auth screen; null after a sign-in or sign-out. */
  readonly ended: string | null
  /** The server's name and rules, signed in or out: the last known ones until it answers. Signed in, `store.server` is the same. */
  readonly info: ServerInfo
  /** Rejects with the client's `AuthFailed` (`message`, optional `field`). */
  readonly signIn: (input: SignIn) => Promise<Person>
  readonly emailCode: (input: { readonly email: string; readonly purpose: EmailCodePurpose }) => Promise<void>
  readonly resetPassword: (input: {
    readonly email: string
    readonly code: string
    readonly password: string
  }) => Promise<Person>
  readonly signUp: (input: SignUp) => Promise<Person>
  readonly signOut: () => Promise<void>
  /** The server in use; null until the person picks one (native without a saved choice or build default). */
  readonly server: Server | null
  /** Whether the person may change it (native); the web sticks to its origin. */
  readonly pickable: boolean
  /** Signs out of the current server (if signed in), then uses `next` from now on, also after a restart. */
  readonly changeServer: (next: Server) => Promise<void>
}

type State = {
  readonly boot: Boot
  readonly session: Session | null
  readonly ended: string | null
  readonly server: Server | null
  readonly info: ServerInfo
}

const AuthCtx = createContext<Auth | null>(null)
const SessionCtx = createContext<Session | null>(null)

/** Runs `f` on the client; rejects with its typed failure (e.g. `AuthFailed`), else a generic Error. */
const run = <A, E>(rt: Runtime, f: (c: NawahClientShape) => Effect.Effect<A, E>) =>
  rt
    .runPromiseExit(
      Effect.gen(function* () {
        return yield* f(yield* NawahClient)
      }),
    )
    .then((exit) => {
      if (Exit.isSuccess(exit)) return exit.value
      const e = Cause.findErrorOption(exit.cause)
      throw Option.isSome(e) ? e.value : new Error(t("common.error"))
    })

// One client per server, shared by every provider mount (StrictMode mounts twice); changeServer replaces it.
let server = savedServer()
let runtime: Promise<Runtime> | null = null
const getRuntime = () =>
  (runtime ??= server
    ? backend(server).then((layer) => ManagedRuntime.make(layer))
    : Promise.reject(new Error(t("server.none"))))

export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<State>({
    boot: "checking",
    session: null,
    ended: null,
    server,
    info: knownInfo(server),
  })

  const current = useRef<Session | null>(null)

  const actions = useMemo(() => {
    const signedOut = (ended: string | null) => {
      void current.current?.dispose()
      current.current = null
      setState((s) => ({ ...s, boot: "signed-out", session: null, ended }))
    }
    const learned = (info: ServerInfo) => {
      rememberInfo(server, info)
      setState((s) => ({ ...s, info }))
    }
    /** Asks the server for its rules (the auth screens follow them); unreachable keeps what is known. */
    const learn = () => {
      const asked = server
      void getRuntime()
        .then((rt) => run(rt, (c) => c.info))
        .then((info) => (server === asked ? learned(info) : undefined))
        .catch(() => {})
    }
    const start = (rt: Runtime) => {
      if (current.current) return
      const session = makeSession({
        accountId: "me",
        runtime: rt,
        onEnded: () => signedOut(t("fail.session")),
        info: knownInfo(server),
        onInfo: learned,
      })
      current.current = session
      setState((s) => ({ ...s, boot: "signed-in", session, ended: null }))
    }
    const enter = async (f: (c: NawahClientShape) => Effect.Effect<Person, AuthFailed>) => {
      const rt = await getRuntime()
      const person = await run(rt, f)
      start(rt)
      return person
    }
    return {
      start,
      learn,
      signedOut,
      signIn: (input: SignIn) => enter((c) => c.signIn(input)),
      signUp: (input: SignUp) => enter((c) => c.signUp(input)),
      emailCode: async (input: { readonly email: string; readonly purpose: EmailCodePurpose }) =>
        run(await getRuntime(), (c) => c.emailCode(input)),
      resetPassword: (input: { readonly email: string; readonly code: string; readonly password: string }) =>
        enter((c) => c.resetPassword(input)),
      signOut: async () => {
        const rt = await getRuntime()
        signedOut(null)
        await run(rt, (c) => c.signOut)
      },
      changeServer: async (next: Server) => {
        const old = runtime
        // Signed in: end the session on the old server first (a dead server gets 3 seconds), without the
        // "session ended" notice its closing socket would raise.
        if (current.current && old) {
          void current.current.dispose()
          current.current = null
          await run(await old, (c) => c.signOut.pipe(Effect.timeout("3 seconds"))).catch(() => {})
        }
        server = next
        runtime = null
        saveServer(next)
        writeToken(null)
        void old?.then((rt) => rt.dispose())
        setState({ boot: "signed-out", session: null, ended: null, server: next, info: knownInfo(next) })
        learn()
      },
    }
  }, [])

  useEffect(() => {
    let live = true
    actions.learn()
    if (!server) {
      setState((s) => (s.boot === "checking" ? { ...s, boot: "signed-out" } : s))
      return
    }
    void getRuntime().then((rt) =>
      run(rt, (c) => c.restore)
        // Offline or a server error at start: the auth screen, as on the web.
        .catch(() => null)
        .then((person) => {
          if (!live) return
          if (person) actions.start(rt)
          else setState((s) => (s.boot === "checking" ? { ...s, boot: "signed-out" } : s))
        }),
    )
    return () => {
      live = false
    }
  }, [actions])

  const auth = useMemo(
    (): Auth => ({
      boot: state.boot,
      ended: state.ended,
      info: state.info,
      signIn: actions.signIn,
      emailCode: actions.emailCode,
      resetPassword: actions.resetPassword,
      signUp: actions.signUp,
      signOut: actions.signOut,
      server: state.server,
      pickable,
      changeServer: actions.changeServer,
    }),
    [actions, state.boot, state.ended, state.server, state.info],
  )
  return (
    <AuthCtx value={auth}>
      <SessionCtx value={state.session}>{children}</SessionCtx>
    </AuthCtx>
  )
}

/** Sign-in state and actions; works signed out. */
export const useAuth = (): Auth => {
  const a = use(AuthCtx)
  if (!a) throw new Error("useAuth needs SessionProvider")
  return a
}

/** The signed-in session; see `./session.ts` for the API. Only screens behind the auth gate call it. */
export const useSession = (): Session => {
  const s = use(SessionCtx)
  if (!s) throw new Error("useSession needs a signed-in account")
  return s
}

/** The session's store and connection; re-renders when either changes. */
export const useSessionState = (): SessionState => {
  const s = useSession()
  return useSyncExternalStore(s.subscribe, s.getState)
}

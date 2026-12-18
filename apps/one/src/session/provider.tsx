// One account per device, like apps/web: restore the stored session, else the auth screen; sign-in starts the
// live session. The client runtime lives as long as the app (the fake keeps its signed-in flag in it).
import { type AuthFailed, NawahClient, type NawahClientShape, type SignUp } from "@nawah/client"
import type { Person } from "@nawah/contracts"
import { Cause, Effect, Exit, ManagedRuntime, Option } from "effect"
import { createContext, type ReactNode, use, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { t } from "../i18n.ts"
import { backend } from "./backend.ts"
import { makeSession, type Session, type SessionState } from "./session.ts"

type Runtime = ManagedRuntime.ManagedRuntime<never, never>
export type Boot = "checking" | "signed-out" | "signed-in"

export interface Auth {
  readonly boot: Boot
  /** Why the last session ended ("Your session ended…"), for the auth screen; null after a sign-in or sign-out. */
  readonly ended: string | null
  /** Rejects with the client's `AuthFailed` (`message`, optional `field`). */
  readonly signIn: (input: { readonly email: string; readonly password: string }) => Promise<Person>
  readonly signUp: (input: SignUp) => Promise<Person>
  readonly signOut: () => Promise<void>
}

type State = { readonly boot: Boot; readonly session: Session | null; readonly ended: string | null }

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

// One client per page load, shared by every provider mount (StrictMode mounts twice).
let runtime: Promise<Runtime> | null = null
const getRuntime = () => (runtime ??= backend().then((layer) => ManagedRuntime.make(layer)))

export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<State>({ boot: "checking", session: null, ended: null })

  const current = useRef<Session | null>(null)

  const actions = useMemo(() => {
    const signedOut = (ended: string | null) => {
      void current.current?.dispose()
      current.current = null
      setState({ boot: "signed-out", session: null, ended })
    }
    const start = (rt: Runtime) => {
      if (current.current) return
      const session = makeSession({ accountId: "me", runtime: rt, onEnded: () => signedOut(t("fail.session")) })
      current.current = session
      setState({ boot: "signed-in", session, ended: null })
    }
    const enter = async (f: (c: NawahClientShape) => Effect.Effect<Person, AuthFailed>) => {
      const rt = await getRuntime()
      const person = await run(rt, f)
      start(rt)
      return person
    }
    return {
      start,
      signedOut,
      signIn: (input: { readonly email: string; readonly password: string }) => enter((c) => c.signIn(input)),
      signUp: (input: SignUp) => enter((c) => c.signUp(input)),
      signOut: async () => {
        const rt = await getRuntime()
        signedOut(null)
        await run(rt, (c) => c.signOut)
      },
    }
  }, [])

  useEffect(() => {
    let live = true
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
      signIn: actions.signIn,
      signUp: actions.signUp,
      signOut: actions.signOut,
    }),
    [actions, state.boot, state.ended],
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

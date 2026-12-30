// One account per device, like apps/web: restore the stored session, else the auth screen; sign-in starts the
// live session. The client runtime lives as long as the app (the fake keeps its signed-in flag in it).
import {
  type AuthFailed,
  type Invite,
  type InviteView,
  lookUpInvite,
  NawahClient,
  type NawahClientShape,
  type SignIn,
  type SignUp,
} from "@nawah/client"
import type {
  EmailCodePurpose,
  Message,
  Person,
  PolicyDoc,
  PolicyLang,
  PolicyPage,
  ServerInfo,
  MyDecision,
} from "@nawah/contracts"
import { Cause, Effect, Exit, ManagedRuntime, Option } from "effect"
import { One } from "one"
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { dropPush } from "../app/push" // no extension: the platform file wins
import { isVisible } from "../app/visible.ts"
import type { Store } from "@nawah/client"
import { t } from "../i18n.ts"
import { toasts } from "../ui/toasts.ts"
import { enterAccount, forgetPerson, keepOn, lastPerson, leaveAccount, onForgetPerson } from "./account.ts"
import { liveMessage } from "./calm.ts"
import { GateCtx } from "./gate.tsx"
import { backend, pickable, savedServer, saveServer } from "./backend.ts"
import type { Server } from "./server.ts"
import { knownInfo, rememberInfo, savedInfo } from "./serverInfo.ts"
import { applyServerLook, followServerLanguage } from "./serverLook.ts"
import { makeSession, type Session, type SessionState } from "./session.ts"
import { restoreAccount } from "./restore.ts"
import { keeper } from "./keeper.ts"
import { forgetStore, readStore, saveStore } from "./saved.ts"
import { readPref, readToken, writePref, writeToken } from "./storage.ts"

type Runtime = ManagedRuntime.ManagedRuntime<never, never>
/** `unreachable`: somebody may be signed in, but the server doesn't answer. */
export type Boot = "checking" | "unreachable" | "signed-out" | "signed-in"

export interface Auth {
  readonly boot: Boot
  /** While the server doesn't answer: asks it again now, not in a moment. */
  readonly retry: () => void
  /** Signed out: false while the server doesn't answer. It is asked again every few seconds. */
  readonly reached: boolean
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
  /** What an invite opens, or why it doesn't. Works signed out. */
  readonly inviteView: (invite: Pick<Invite, "kind" | "code">) => Promise<InviteView>
  /** One of the server's policies, signed in or out; null when it has none. */
  readonly policy: (page: PolicyPage, lang: PolicyLang) => Promise<PolicyDoc | null>
  /** Asks the server again what it says of itself (`info`). */
  readonly learn: () => Promise<void>
  readonly signOut: () => Promise<void>
  /** The one appeal of somebody banned; null when they aren't any more. Rejects with `AuthFailed`. */
  readonly appealBan: (input: {
    readonly email: string
    readonly password: string
    readonly text: string
  }) => Promise<MyDecision | null>
  /** Deletes the account for good; `email` for someone who isn't signed in. Rejects with `AuthFailed`. */
  readonly deleteAccount: (input: { readonly password: string; readonly email?: string }) => Promise<void>
  /** It just happened, here: the pages say so until `afterDeleted`. */
  readonly deleted: boolean
  readonly afterDeleted: () => void
  /** The server in use; null until the person picks one (native without a saved choice or build default). */
  readonly server: Server | null
  /** Whether the person may change it (native); the web sticks to its origin. */
  readonly pickable: boolean
  /** Signs out of the current server (if signed in), then uses `next` from now on, also after a restart. */
  readonly changeServer: (next: Server) => Promise<void>
}

type State = {
  readonly boot: Boot
  readonly reached: boolean
  readonly session: Session | null
  readonly ended: string | null
  readonly deleted: boolean
  readonly server: Server | null
  readonly info: ServerInfo
}

const AuthCtx = createContext<Auth | null>(null)
const SessionCtx = createContext<Session | null>(null)

/** What waits behind an Undo belongs to this account: it is sent now, while the session still can. A dead server gets
 *  3 seconds. */
const settleUndo = () => Promise.race([toasts.flush(), new Promise<void>((done) => setTimeout(done, 3000))])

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

/** How long a silent server gets before the app says so, and how often it is asked again. */
const PATIENCE_MS = 8000
const PAUSE_MS = 5000

/** How long a first visit waits for the server's rules before the auth screens show without them. */
const FIRST_ANSWER_MS = 2000

const prefs = { read: readPref, write: writePref }
keepOn(prefs)
onForgetPerson(() => forgetStore(prefs))

/** Writing the list takes a few milliseconds: once things rest, but while they never do, still this often. */
const REST_MS = 2000
const MOST_MS = 15_000
/** Keeps the session's chats for the next start, and when the app is left. */
const keepStore = (session: Session, of: Server | null) => {
  let kept = session.getState().store
  const { changed, flush } = keeper({
    rest: REST_MS,
    most: MOST_MS,
    save: () => {
      const { store, chats } = session.getState()
      if (session.ended() || store === kept || chats !== "ready" || !session.confirmed()) return
      kept = store
      saveStore(prefs, of, store)
    },
  })
  session.subscribe(changed)
  const left = One.AppState.subscribe((s) => {
    if (session.ended()) left()
    else if (s === "background") flush()
  })
}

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
    reached: true,
    session: null,
    ended: null,
    deleted: false,
    server,
    info: knownInfo(server),
  })

  const current = useRef<Session | null>(null)
  const restoring = useRef<{ again: () => void; stop: () => void } | null>(null)

  const actions = useMemo(() => {
    const signedOut = (ended: string | null) => {
      toasts.forget()
      forgetPerson()
      dropPush()
      void current.current?.dispose()
      current.current = null
      setState((s) => ({ ...s, boot: "signed-out", session: null, ended }))
    }
    const learned = (info: ServerInfo) => {
      rememberInfo(server, info)
      applyServerLook(info)
      setState((s) => ({ ...s, info }))
    }
    /** Asks the server for its rules (the auth screens follow them); unreachable keeps what is known. */
    const learn = (): Promise<void> => {
      const asked = server
      return getRuntime()
        .then((rt) => run(rt, (c) => c.info))
        .then((info) => {
          if (server !== asked) return
          setState((s) => (s.reached ? s : { ...s, reached: true }))
          learned(info)
          followServerLanguage(asked)
        })
        .catch(() => {
          if (server === asked && server !== null) setState((s) => (s.reached ? { ...s, reached: false } : s))
        })
    }
    /** While my account is being deleted, its session ends before the answer comes. */
    let deleting: "asked" | "ended" | null = null
    const start = (rt: Runtime, person: Person, seed?: Store) => {
      if (current.current) return
      enterAccount(person.id)
      const session = makeSession({
        accountId: "me",
        runtime: rt,
        onEnded: () => {
          if (deleting === null) signedOut(t("fail.session"))
          else deleting = "ended"
        },
        visible: isVisible,
        info: knownInfo(server),
        onInfo: learned,
        prefs,
        ...(seed ? { seed } : {}),
      })
      current.current = session
      keepStore(session, server)
      setState((s) => ({ ...s, boot: "signed-in", session, ended: null }))
    }
    const enter = async (f: (c: NawahClientShape) => Effect.Effect<Person, AuthFailed>) => {
      const rt = await getRuntime()
      const person = await run(rt, f)
      // Whoever signs in starts with what the server says, not with a copy.
      forgetStore(prefs)
      start(rt, person)
      return person
    }
    /** Ends the session on screen without signing out. */
    const drop = () => {
      forgetPerson()
      void current.current?.dispose()
      current.current = null
    }
    return {
      start,
      drop,
      learn,
      signedOut,
      signIn: (input: SignIn) => enter((c) => c.signIn(input)),
      signUp: (input: SignUp) => enter((c) => c.signUp(input)),
      inviteView: async (invite: Pick<Invite, "kind" | "code">) =>
        run(await getRuntime(), (c) => lookUpInvite(c, invite)),
      policy: async (page: PolicyPage, lang: PolicyLang) => run(await getRuntime(), (c) => c.policy(page, lang)),
      emailCode: async (input: { readonly email: string; readonly purpose: EmailCodePurpose }) =>
        run(await getRuntime(), (c) => c.emailCode(input)),
      resetPassword: (input: { readonly email: string; readonly code: string; readonly password: string }) =>
        enter((c) => c.resetPassword(input)),
      appealBan: async (input: { readonly email: string; readonly password: string; readonly text: string }) =>
        run(await getRuntime(), (c) => c.appealBan(input)),
      signOut: async () => {
        const rt = await getRuntime()
        await settleUndo()
        signedOut(null)
        leaveAccount()
        await run(rt, (c) => c.signOut)
      },
      deleteAccount: async (input: { readonly password: string; readonly email?: string }) => {
        const rt = await getRuntime()
        deleting = "asked"
        try {
          await run(rt, (c) => c.deleteAccount(input))
          signedOut(null)
          leaveAccount()
          setState((s) => ({ ...s, deleted: true }))
        } catch (e) {
          if ((deleting as string) === "ended") signedOut(t("fail.session"))
          throw e
        } finally {
          deleting = null
        }
      },
      afterDeleted: () => setState((s) => ({ ...s, deleted: false })),
      changeServer: async (next: Server) => {
        restoring.current?.stop()
        const old = runtime
        // Signed in: end the session on the old server first (a dead server gets 3 seconds), without the
        // "session ended" notice its closing socket would raise.
        if (current.current && old) {
          await settleUndo()
          dropPush()
          void current.current.dispose()
          current.current = null
          await run(await old, (c) => c.signOut.pipe(Effect.timeout("3 seconds"))).catch(() => {})
        }
        leaveAccount()
        server = next
        runtime = null
        saveServer(next)
        writeToken(null)
        void old?.then((rt) => rt.dispose())
        setState({
          boot: "signed-out",
          reached: true,
          session: null,
          ended: null,
          deleted: false,
          server: next,
          info: knownInfo(next),
        })
        applyServerLook(knownInfo(next))
        void learn()
      },
    }
  }, [])

  useEffect(() => {
    let live = true
    const heard = actions.learn()
    if (!server) {
      setState((s) => (s.boot === "checking" ? { ...s, boot: "signed-out" } : s))
      return
    }
    const settled = (boot: Boot) => live && setState((s) => (s.boot === "signed-in" ? s : { ...s, boot }))
    // Who was here last opens at once, with the chats of that visit. The server still says whether their session holds.
    const seed = readToken() === null ? null : readStore(prefs, server, lastPerson())
    if (seed?.me) {
      const { person } = seed.me
      void getRuntime().then((rt) => live && actions.start(rt, person, seed))
    }
    const restore = restoreAccount({
      ask: () => getRuntime().then((rt) => run(rt, (c) => c.restore)),
      found: (person) =>
        void getRuntime().then((rt) => {
          if (!live) return
          // The session is somebody else's than the copy: nothing of it stays.
          if (seed && seed.me?.person.id !== person.id) actions.drop()
          actions.start(rt, person)
        }),
      none: () => {
        // Also a session that ended while the app was closed.
        dropPush()
        if (current.current) return actions.signedOut(t("fail.session"))
        // The first visit waits a moment for the rules, so a workspace never flashes the welcome story.
        if (savedInfo(server)) settled("signed-out")
        else
          void Promise.race([heard, new Promise<void>((done) => setTimeout(done, FIRST_ANSWER_MS))]).then(() =>
            settled("signed-out"),
          )
      },
      unreachable: () => settled("unreachable"),
      patience: PATIENCE_MS,
      pause: PAUSE_MS,
    })
    restoring.current = restore
    return () => {
      live = false
      restore.stop()
    }
  }, [actions])

  // Signed out and the server is silent: ask until it answers, so the pages come by themselves.
  const silent = state.boot === "signed-out" && !state.reached
  useEffect(() => {
    if (!silent) return
    const timer = setInterval(() => void actions.learn(), PAUSE_MS)
    return () => clearInterval(timer)
  }, [silent, actions])

  const auth = useMemo(
    (): Auth => ({
      boot: state.boot,
      reached: state.reached,
      retry: () => {
        setState((s) => (s.boot === "unreachable" ? { ...s, boot: "checking" } : s))
        restoring.current?.again()
        if (silent) void actions.learn()
      },
      ended: state.ended,
      info: state.info,
      signIn: actions.signIn,
      emailCode: actions.emailCode,
      resetPassword: actions.resetPassword,
      appealBan: actions.appealBan,
      inviteView: actions.inviteView,
      signUp: actions.signUp,
      policy: actions.policy,
      learn: actions.learn,
      signOut: actions.signOut,
      deleteAccount: actions.deleteAccount,
      deleted: state.deleted,
      afterDeleted: actions.afterDeleted,
      server: state.server,
      pickable,
      changeServer: actions.changeServer,
    }),
    [actions, silent, state.boot, state.reached, state.ended, state.deleted, state.server, state.info],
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

/** The session's store and connection; re-renders when either changes, but not as a Bot's reply grows (./calm.ts), and in
 *  a row of a long list only when something changes that the row can show (./gate.tsx). */
export const useSessionState = (): SessionState => {
  const s = useSession()
  const gate = use(GateCtx)
  const subscribe = useCallback((changed: () => void) => gate.subscribe(s, changed), [gate, s])
  return useSyncExternalStore(subscribe, () => gate.read(s))
}

/** A message with the words it has by now, while a Bot is still writing it. */
export const useLiveMessage = (m: Message): Message => {
  const s = useSession()
  return useSyncExternalStore(s.subscribe, () => liveMessage(s, m))
}

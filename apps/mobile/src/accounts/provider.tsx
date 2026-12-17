import AsyncStorage from "@react-native-async-storage/async-storage"
import { layerReal, NawahClient, type NawahClientShape, probeServer, type SignUp, type TokenStore } from "@nawah/client"
import { SignInRequest, SignUpRequest } from "@nawah/contracts"
import { Effect, Option, Schema } from "effect"
import * as SecureStore from "expo-secure-store"
import { createContext, use, useEffect, useState, type ReactNode } from "react"
import { toast } from "../components/toast.tsx"
import { type Account, defaultServerUrl, makeAccounts, type AccountsState } from "./accounts.ts"

const accounts = makeAccounts({
  storage: AsyncStorage,
  secrets: SecureStore,
  defaultServerUrl: defaultServerUrl({ EXPO_PUBLIC_NAWAH_URL: process.env.EXPO_PUBLIC_NAWAH_URL }),
  endSession: (a) => withClient(a.serverUrl, accounts.tokens(a.id), (c) => c.signOut),
})

/** One account's client, for the bridge. */
export const layerFor = (a: Account) => layerReal(a.serverUrl, accounts.tokens(a.id))

/** Runs `f` against a server with a client that lives only as long as `f`. */
const withClient = <A, E>(serverUrl: string, tokens: TokenStore, f: (c: NawahClientShape) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    return yield* f(yield* NawahClient)
  }).pipe(Effect.provide(layerReal(serverUrl, tokens)))

/** Rejects with the failure's own words, for the form. */
const run = <A, E extends { readonly message: string }>(e: Effect.Effect<A, E>) =>
  Effect.runPromise(e.pipe(Effect.mapError((x) => new Error(x.message))))

/** A stored session is gone only when the server says so; offline or slow keeps the account. */
const sessionGone = (a: Account) =>
  withClient(a.serverUrl, accounts.tokens(a.id), (c) => c.restore).pipe(
    Effect.map((person) => person === null),
    Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => Effect.succeed(false) }),
    Effect.orElseSucceed(() => false),
  )

type Server = { url: string; name: string | null }
export type AuthInput = { readonly mode: "sign-in" | "sign-up" } & SignUp

const ENDED = "Your session ended. Sign in again."

const useAccountsState = () => {
  const [state, setState] = useState<AccountsState | null>(null)
  // The server the next sign-in uses: the default unless the person changed it.
  const [server, setServer] = useState<Server>({ url: accounts.defaultServerUrl, name: null })
  const save = (e: Effect.Effect<AccountsState>) => Effect.runPromise(e).then(setState)
  const label = (a: Account) => accounts.label(a)
  /** The server refused this account's session: remove it and say so. */
  const end = (a: Account) => {
    toast(accounts.label(a) === a.person.displayName ? ENDED : `${accounts.label(a)}: ${ENDED}`)
    return save(accounts.signOut(a.id))
  }

  useEffect(() => {
    void Effect.runPromise(accounts.load).then((s) => {
      setState(s)
      // Restore every account in the background; drop the ones whose session is gone.
      for (const a of s.accounts) void Effect.runPromise(sessionGone(a)).then((gone) => void (gone && end(a)))
    })
  }, [])

  return {
    state,
    active: state?.accounts.find((a) => a.id === state.activeId) ?? null,
    label,
    defaultServerUrl: accounts.defaultServerUrl,
    server,
    resetServer: () => setServer({ url: accounts.defaultServerUrl, name: null }),
    /** Checks the address is a Nawah server; rejects with words for the sheet. */
    changeServer: async (input: string) => {
      const { url, info } = await run(probeServer(input))
      setServer({ url, name: info.name })
    },
    /** Signs in or up against `server` and makes that account active. Rejects with words for the form. */
    authenticate: async ({ mode, ...input }: AuthInput) => {
      // The web's checks and words (`apps/web/src/app/App.ts` SubmittedAuth).
      if (mode === "sign-in" && Option.isNone(Schema.decodeUnknownOption(SignInRequest)(input))) {
        throw new Error("Enter your email and a password of at least 8 characters.")
      }
      if (mode === "sign-up" && Option.isNone(Schema.decodeUnknownOption(SignUpRequest)(input))) {
        throw new Error(
          "Use a real email, 8+ character password, a handle of 3–30 lowercase letters, digits or _, and a name.",
        )
      }
      let token: string | null = null
      const memory: TokenStore = { get: Effect.sync(() => token), set: (t) => Effect.sync(() => void (token = t)) }
      const person = await run(
        withClient(server.url, memory, (c) =>
          mode === "sign-up" ? c.signUp(input) : c.signIn({ email: input.email, password: input.password }),
        ),
      )
      if (token === null) throw new Error("The server sent something unexpected.")
      const { id, handle, displayName, avatarColor } = person
      await save(
        accounts.add({
          serverUrl: server.url,
          serverName: server.name,
          person: { id, handle, displayName, avatarColor },
          token,
        }),
      )
    },
    switchTo: (id: string) => save(accounts.switchTo(id)),
    /** Ends the server session (best effort) and removes the account from this phone. */
    signOut: (id: string) => save(accounts.signOut(id)),
    end,
  }
}

const Ctx = createContext<ReturnType<typeof useAccountsState> | null>(null)

export const AccountsProvider = ({ children }: { children: ReactNode }) => (
  <Ctx value={useAccountsState()}>{children}</Ctx>
)

export const useAccounts = () => {
  const c = use(Ctx)
  if (!c) throw new Error("useAccounts outside AccountsProvider")
  return c
}

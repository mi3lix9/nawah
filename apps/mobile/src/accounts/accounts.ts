import { DisplayName, Handle, PersonId } from "@nawah/contracts"
import { Effect, Option, Schema, Semaphore } from "effect"

/** One signed-in person on one server. The same person on two servers is two accounts. */
export const Account = Schema.Struct({
  id: Schema.String,
  serverUrl: Schema.String,
  serverName: Schema.NullOr(Schema.String),
  person: Schema.Struct({ id: PersonId, handle: Handle, displayName: DisplayName, avatarColor: Schema.String }),
})
export type Account = typeof Account.Type

const Saved = Schema.Struct({ accounts: Schema.Array(Account), activeId: Schema.NullOr(Schema.String) })
export type AccountsState = typeof Saved.Type
const SavedJson = Schema.fromJsonString(Saved)

const empty: AccountsState = { accounts: [], activeId: null }
const KEY = "nawah.accounts"
// SecureStore keys allow only [A-Za-z0-9._-]; account ids are made of those.
const tokenKey = (id: string) => `nawah.token.${id}`

/** AsyncStorage's shape. */
export interface ListStorage {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
}
/** expo-secure-store's shape. */
export interface SecretStorage {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
  deleteItemAsync(key: string): Promise<void>
}

/** Lowercase scheme and host, no trailing slash, so one server has one spelling. */
export const normalizeServerUrl = (url: string) =>
  url
    .trim()
    .replace(/\/+$/, "")
    .replace(/^[a-z]+:\/\/[^/]+/i, (origin) => origin.toLowerCase())

export const serverHost = (url: string) => url.replace(/^[a-z]+:\/\//i, "").split("/")[0] ?? url

/** `EXPO_PUBLIC_NAWAH_URL`, else the dev server on this machine. */
export const defaultServerUrl = (env: Record<string, string | undefined>) =>
  normalizeServerUrl(env["EXPO_PUBLIC_NAWAH_URL"] || "http://localhost:4410")

export const makeAccounts = (deps: {
  storage: ListStorage
  secrets: SecretStorage
  defaultServerUrl: string
  newId?: () => string
  /** Ends the account's session on its server; best effort, for sign-out. */
  endSession?: (a: Account) => Effect.Effect<void>
}) => {
  // Every change is load → write → save; one at a time, so parallel ones can't undo each other.
  const lock = Semaphore.makeUnsafe(1)
  const serial = lock.withPermits(1)
  const newId = deps.newId ?? (() => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`)
  const save = (s: AccountsState) =>
    Effect.promise(() => deps.storage.setItem(KEY, Schema.encodeSync(SavedJson)(s))).pipe(Effect.as(s))

  /** Unreadable or corrupt storage reads as no accounts. */
  const load = Effect.promise(() => deps.storage.getItem(KEY)).pipe(
    Effect.map((raw) =>
      raw === null ? empty : Option.getOrElse(Schema.decodeUnknownOption(SavedJson)(raw), () => empty),
    ),
  )

  /** Signs in: adds the account, or updates it when this (server, person) is already here, and makes it active. */
  const add = (input: Omit<Account, "id"> & { token: string }) =>
    serial(
      Effect.gen(function* () {
        const s = yield* load
        const serverUrl = normalizeServerUrl(input.serverUrl)
        const same = s.accounts.find((a) => a.serverUrl === serverUrl && a.person.id === input.person.id)
        const account: Account = {
          id: same?.id ?? newId(),
          serverUrl,
          serverName: input.serverName,
          person: input.person,
        }
        yield* Effect.promise(() => deps.secrets.setItemAsync(tokenKey(account.id), input.token))
        return yield* save({
          accounts: same ? s.accounts.map((a) => (a.id === same.id ? account : a)) : [...s.accounts, account],
          activeId: account.id,
        })
      }),
    )

  const switchTo = (id: string) =>
    serial(
      Effect.flatMap(load, (s) =>
        s.accounts.some((a) => a.id === id) ? save({ ...s, activeId: id }) : Effect.succeed(s),
      ),
    )

  /** Signs out of one account, on its server too when it answers within 3 s; the others stay. The next one becomes active. */
  const signOut = (id: string) =>
    Effect.gen(function* () {
      const a = (yield* load).accounts.find((x) => x.id === id)
      if (a && deps.endSession) {
        yield* deps
          .endSession(a)
          .pipe(Effect.timeoutOrElse({ duration: "3 seconds", orElse: () => Effect.void }), Effect.ignoreCause)
      }
      return yield* serial(
        Effect.gen(function* () {
          const s = yield* load
          yield* Effect.promise(() => deps.secrets.deleteItemAsync(tokenKey(id)))
          const accounts = s.accounts.filter((x) => x.id !== id)
          return yield* save({ accounts, activeId: s.activeId === id ? (accounts[0]?.id ?? null) : s.activeId })
        }),
      )
    })

  const token = (id: string) => Effect.promise(() => deps.secrets.getItemAsync(tokenKey(id)))

  /** One account's slot in secure storage, as `@nawah/client`'s `TokenStore`. */
  const tokens = (id: string) => ({
    get: token(id),
    set: (t: string | null) =>
      Effect.promise(() =>
        t === null ? deps.secrets.deleteItemAsync(tokenKey(id)) : deps.secrets.setItemAsync(tokenKey(id), t),
      ),
  })

  /** Default-server accounts show the name only; others add the server's name (or host). */
  const label = (a: Account) =>
    a.serverUrl === deps.defaultServerUrl
      ? a.person.displayName
      : `${a.person.displayName} · ${a.serverName ?? serverHost(a.serverUrl)}`

  return { defaultServerUrl: deps.defaultServerUrl, load, add, switchTo, signOut, token, tokens, label }
}
export type Accounts = ReturnType<typeof makeAccounts>

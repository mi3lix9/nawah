# Errors

Errors that cross the wire are tagged classes in `packages/contracts/src/errors.ts` (and `ConnectorRevoked` in `connector.ts`). Catch them by `_tag`.

```ts
import { Effect } from "effect"

declare const call: Effect.Effect<void, { readonly _tag: "RateLimited"; readonly retryAfterMs: number } | { readonly _tag: "Invalid"; readonly message: string }>

export const handled = call.pipe(
  Effect.catchTag("RateLimited", (e) => Effect.sleep(e.retryAfterMs)),
  Effect.catchTag("Invalid", (e) => Effect.logWarning(e.message)),
)
```

## 📡 Client API errors (`ApiError`)

Every `NawahRpcs` method can fail with one of these six.

| Tag | Fields | Retry? | When it happens | What to do |
|---|---|---|---|---|
| `Unauthenticated` | none | No | Missing, unknown or expired session; a ticket that is unknown, used, expired or whose session ended | Sign in again |
| `Forbidden` | `message` | No | You are not a member, not the author, not the owner, or not an admin for this action | Ask the owner or an admin, or use another account |
| `NotFound` | `what`, `id` | No | The thing does not exist, or you cannot see it | Refresh the list |
| `Invalid` | `message` | No | A business rule failed: for example "Your computer is offline", a handle that does not fit, a bad invite | Read the message and fix the input |
| `Conflict` | `message` | No | Two writers raced: an approval already decided, a name or handle already taken | Reload, then decide again if it still applies |
| `RateLimited` | `retryAfterMs` | **Yes**, after the wait | More than 20 messages in 10 s from one person, or more than 5 connector link codes in an hour | Wait `retryAfterMs`, then retry |

## 🌐 HTTP routes

Auth and the claim route answer with JSON `{ error, message }`. Sign-up adds `field` (`email`, `password`, `handle` or `displayName`) when one field is at fault, so a client can show the words under it.

| Route | Status | Meaning |
|---|---|---|
| `POST /api/auth/sign-up` | 400 | A field does not match the schema (email, password 8 to 200 characters, optional handle in any case, display name); `field` names the first one |
| | 409 | `Conflict`: the email (`field: "email"`) or the handle (`field: "handle"`, including a Bot's) is taken |
| `POST /api/auth/sign-in` | 400 | Invalid body |
| | 401 | Wrong email or wrong password (the same answer for both) |
| `POST /api/auth/ws-ticket` | 401 | Missing, invalid or expired session |
| `POST /api/connectors/claim` | 400 | Malformed body, or a bad machine name |
| | 401 | Any bad code: wrong, used or expired |
| `GET /connector` upgrade | 401 | Unknown connector token, or a session token |

## 🔌 Connector socket

| Tag | When | What the connector does |
|---|---|---|
| `ConnectorRevoked` | The token was revoked in Nawah. A revoked token can still open the socket, and is answered `ConnectorRevoked` on `connector.hello` | Revokes its T3 session, deletes its config and exits with code 78 |

`ConnectorOffline` (`connectorId`) exists in the contracts but is not part of `ApiError`. A person who asks for projects or an answer while their computer is down gets `Invalid("Your computer is offline")`.

## 🖥️ Connector CLI errors

Printed as one line. The process exits with the code shown.

| Tag | Meaning | Exit |
|---|---|---|
| `CliError` | A handled CLI failure, for example "Not linked yet" | `1`, or `78` when not linked or removed |
| `ConfigError` | The config file cannot be read, parsed or written | `78` for an invalid or unparsable file, else `1` |
| `DiscoverError` | No T3 found, the `t3` command is missing or failed, a protocol mismatch, a rejected pairing code | `1` |
| `ClaimError` | The Nawah server rejected the link code, or could not be reached | `1` |
| `T3Error` | A failure talking to T3 | `1` |

See [Connect your computer](03-connect-your-computer.md#-exit-codes) for what to do.

## 🤖 Bot turn outcomes

These are not errors on the wire. They show in the Bot's reply.

| Outcome | Why | What to do |
|---|---|---|
| `failed` | T3 refused to start or run the turn, for example a brand-new T3 project with no model to use. The error text becomes the reply | Fix it in T3 and send again |
| `interrupted` | The connector dropped, or the server restarted, while the Bot worked. A turn that waits for an Approval goes on instead | Send the message again |
| `stopped` | Someone pressed **Stop** | Nothing |
| Approval `expired` | The turn ended or was stopped while the approval waited, or it was answered in T3 | Send the message again |

Next: [Security](11-security.md)

import { newVapidKeys } from "./crypto.ts"

// `bun apps/server/src/push/vapidKeys.ts`: prints a new web push key pair for the server's environment. It is stored
// nowhere; keep the private one like a password (specs/bot-summaries/PUSH.md).
const { publicKey, privateKey } = await newVapidKeys()
console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}`)

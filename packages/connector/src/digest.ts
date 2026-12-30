import { createHash } from "node:crypto"

/** SHA-256 in hex. `node:crypto`, so it runs under Node and Bun alike. */
export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")

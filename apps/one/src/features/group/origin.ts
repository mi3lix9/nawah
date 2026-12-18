/** Where invite links point: the server's web app (a phone has no origin of its own). */
export const appOrigin = () => (process.env.ONE_PUBLIC_NAWAH_URL ?? "").replace(/\/+$/, "")

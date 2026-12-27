/** On a `<form>`: errors stand under their fields in the app's language, never in the browser's own bubble. */
export const ownErrors: object = process.env.ONE_PLATFORM === "web" ? { noValidate: true } : {}

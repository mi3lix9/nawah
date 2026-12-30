/** The oldest Node that runs the connector: the first with a global `WebSocket`. `engines` in the npm package says the same. */
export const MIN_NODE = 22

/** What to tell somebody whose Node is too old, or null when it will do. Bun says which Node it stands in for, so it passes. */
export const nodeTooOld = (version: string): string | null =>
  Number(version.split(".")[0]) >= MIN_NODE
    ? null
    : `nawah-connector needs Node ${MIN_NODE} or later; this is Node ${version}. Get a newer one from https://nodejs.org, then run the command again.`

/** Native: a thread is its own screen; nothing to resize. */
export const ThreadEdge = (_: { width: number }) => null

/** Native: no side panel, no cap. */
export const fitThreadWidth = (width: number) => width

import type { Picked } from "./picked.ts"

/** Native has no drag and drop or file paste onto a conversation. */
export const useFileDrop = (_enabled: boolean, _onFiles: (files: ReadonlyArray<Picked>) => void) => false

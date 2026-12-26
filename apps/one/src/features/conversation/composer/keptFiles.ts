// The files of messages that aren't sent yet, copied out of the pickers' cache, which the system empties when it likes.
import { One } from "one"
import type { KeptFiles } from "./unsentText.ts"

const fs = () => One.FileSystem
const folder = () => `${fs().getDirectories().documents.replace(/\/$/, "")}/unsent`
const at = (id: string) => `${folder()}/${encodeURIComponent(id)}`

export const keptFiles: KeptFiles = {
  keep: async (id, uri) => {
    try {
      await fs().makeDirectory(folder(), true)
      await fs().copy(uri, at(id))
    } catch {
      // A full disk: it lasts until the app closes.
    }
  },
  open: async (id) => ((await fs().getInfo(at(id))).exists ? at(id) : null),
  drop: (id) =>
    fs()
      .delete(at(id))
      .catch(() => {}),
}

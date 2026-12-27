// The files of messages that aren't sent yet, copied out of the pickers' cache, which the system empties when it likes.
import { One } from "one"
import type { KeptFiles } from "./unsentText.ts"

const fs = () => One.FileSystem
const folder = () => `${fs().getDirectories().documents.replace(/\/$/, "")}/unsent`
const at = (id: string) => `${folder()}/${encodeURIComponent(id)}`

export const keptFiles: KeptFiles = {
  keep: async (id, uri, room) => {
    if (((await fs().getInfo(uri)).size ?? 0) > room) return false
    await fs().makeDirectory(folder(), true)
    await fs().copy(uri, at(id))
    return true
  },
  open: async (id) => ((await fs().getInfo(at(id))).exists ? at(id) : null),
  drop: (id) =>
    fs()
      .delete(at(id))
      .catch(() => {}),
  list: async () => {
    if (!(await fs().getInfo(folder())).exists) return []
    const files = await fs().readDirectory(folder())
    return Promise.all(
      files.map(async (f) => ({ id: decodeURIComponent(f.name), size: (await fs().getInfo(f.uri)).size ?? 0 })),
    )
  },
}

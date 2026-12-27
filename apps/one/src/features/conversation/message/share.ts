import { One } from "one"
import { loadable } from "./loadable"

export const canShare = true
/** Hands a photo or video to another app, as a file with its own name. */
export const shareMedia = async (url: string, name: string, _type: string) => {
  const file = `${One.FileSystem.getDirectories().cache.replace(/\/$/, "")}/${name.replace(/[/\\]/g, "_")}`
  const blob = await (await fetch(url)).blob()
  const data = await loadable(url.startsWith("blob:") ? url : URL.createObjectURL(blob))
  await One.FileSystem.writeFile(file, data.slice(data.indexOf(",") + 1), "base64")
  await One.Share.share([{ type: "file", value: file }])
}

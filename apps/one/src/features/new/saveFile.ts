import { One } from "one"

/** Hands a file to the system's share sheet, where it can be saved or sent. */
export const saveFile = async (name: string, contents: string | Uint8Array<ArrayBuffer>, _type: string) => {
  const file = new One.FileSystem.File(One.FileSystem.Paths.cache, name)
  await file.write(contents)
  await One.Share.share([{ type: "file", value: file.uri }])
}

// Pick a photo from the library (a file dialog on the web) and encode it for `groups.setPhoto` / `me.setPhoto`.
import { One } from "one"
import { t } from "../../i18n.ts"
import { squarePhoto } from "./square.ts"

/** The picked photo as a 512 px JPEG, or null when cancelled. Rejects with "That image can't be used" words. */
export const pickPhoto = async () => {
  const r = await One.ImagePicker.launchLibrary({ mediaTypes: "images" })
  const asset = r.canceled ? undefined : r.assets[0]
  if (!asset) return null
  try {
    return { contentType: "image/jpeg" as const, data: await squarePhoto(asset) }
  } catch {
    throw new Error(t("badImage"))
  }
}

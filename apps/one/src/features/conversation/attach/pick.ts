// The platform's pickers, camera, location, recent photos and microphone through One's device services. They work
// on every target: on the web the pickers are file dialogs, the camera a capture input, the library absent.
import { MAX_ALBUM, type MediaKind } from "@nawah/contracts"
import { One } from "one"
import { isAlbumPick, type Picked } from "./picked.ts"
import { samplesOf } from "./samples"
import { kindOfType, waveformFromSamples } from "@nawah/client"
import { t } from "../../../i18n.ts"

let n = 0
const key = (uri: string) => `${uri}#${n++}`
const nameOf = (uri: string, fallback: string) =>
  decodeURIComponent(uri.split(/[/?#]/).filter(Boolean).pop() ?? fallback)

type ImageAsset = {
  uri: string
  width: number
  height: number
  mimeType?: string
  fileName?: string
  fileSize?: number
  duration?: number
  type?: string
}
const fromImage = (a: ImageAsset): Picked => {
  const type = a.mimeType ?? (a.type === "video" ? "video/mp4" : "image/jpeg")
  return {
    key: key(a.uri),
    uri: a.uri,
    name: a.fileName ?? nameOf(a.uri, a.type === "video" ? "video.mp4" : "photo.jpg"),
    type,
    size: a.fileSize ?? 0,
    kind: kindOfType(type, a.type === "video" ? "video" : "image"),
    width: a.width,
    height: a.height,
    ...(a.duration ? { durationMs: a.duration } : {}),
  }
}

/** More than one message holds: the rest goes in the next one. */
const MORE = MAX_ALBUM * 5

/** The system photo picker (a file dialog on the web): photos and videos. */
export const pickGallery = async (limit = MORE): Promise<Array<Picked>> => {
  const r = await One.ImagePicker.launchLibrary({ mediaTypes: ["images", "videos"], selectionLimit: limit })
  return r.canceled ? [] : albumOnly(r.assets.map(fromImage))
}

/** Gallery never takes what the server stores as a file (svg, heic…): it is refused, to be sent from File. */
const albumOnly = (picks: Array<Picked>) => {
  if (!picks.every(isAlbumPick)) throw new Error(t("attach.notAlbum"))
  return picks
}

/** A new photo from the camera; null when cancelled, "off" when the camera isn't allowed. */
export const takePhoto = async (): Promise<Picked | null | "off"> => {
  const perm = await One.ImagePicker.requestCameraPermissions()
  if (!perm.granted) return "off"
  const r = await One.ImagePicker.launchCamera({ quality: 0.9 })
  const a = r.canceled ? undefined : r.assets[0]
  return a ? fromImage(a) : null
}

/** The system file picker; `audio` offers sound files only. */
export const pickFiles = async (kind: "file" | "audio", limit = MORE): Promise<Array<Picked>> => {
  const r = await One.DocumentPicker.getDocument({ type: kind === "audio" ? "audio/*" : "*/*", multiple: true })
  if (r.canceled) return []
  return r.assets.slice(0, limit).map((a) => {
    const type = a.mimeType ?? "application/octet-stream"
    return {
      key: key(a.uri),
      uri: a.uri,
      name: a.name,
      type,
      size: a.size ?? 0,
      kind: (kind === "audio" || type.startsWith("audio/") ? "audio" : "file") satisfies MediaKind,
    }
  })
}

/** Where the device is, asking first; null when not allowed or unknown. */
export const currentPosition = async () => {
  const status = await One.Location.requestWhenInUsePermission()
  if (status !== "whenInUse" && status !== "always") return null
  const p = await One.Location.getCurrentPosition()
  return { latitude: p.latitude, longitude: p.longitude }
}

/** A photo or video of the library's newest page, before it is exported to a file to send. */
export interface Recent {
  readonly key: string
  /** A content:// URI the grid shows. */
  readonly uri: string
  readonly video: boolean
  readonly width: number
  readonly height: number
  readonly durationMs: number
}

/** Whether the photo library may be read: "ask" when the person hasn't said yet. The web has none. */
export const libraryAccess = (): "yes" | "ask" | "no" => {
  if (process.env.ONE_PLATFORM === "web") return "no"
  const status = One.PhotoLibrary.getReadPermissionStatus()
  return status === "authorized" || status === "limited" ? "yes" : status === "notDetermined" ? "ask" : "no"
}
export const askForLibrary = async () => {
  const status = await One.PhotoLibrary.requestReadPermission()
  return status === "authorized" || status === "limited"
}

/** The newest photos and videos (Android's MediaStore); null where there is no library or no access (the web). */
export const recentMedia = async (limit = 60): Promise<Array<Recent> | null> => {
  if (libraryAccess() !== "yes") return null
  try {
    const page = await One.PhotoLibrary.listAssets(0, limit)
    return page.assets
      .filter((a) => a.mediaType === "image" || a.mediaType === "video")
      .map((a) => ({
        key: a.identifier,
        uri: a.identifier,
        video: a.mediaType === "video",
        width: a.width,
        height: a.height,
        durationMs: a.durationMs,
      }))
  } catch {
    return null
  }
}

/** A library item as a file to upload. */
export const exportRecent = async (r: Recent): Promise<Picked> => {
  const uri = await One.PhotoLibrary.exportOriginalAsset(r.key, false)
  const name = nameOf(uri, r.video ? "video.mp4" : "photo.jpg")
  const ext = name.split(".").pop()?.toLowerCase() ?? ""
  const type = r.video
    ? `video/${ext === "webm" ? "webm" : "mp4"}`
    : `image/${/^(heic|heif|bmp|tiff?|svg)$/.test(ext) ? ext : (({ png: "png", webp: "webp", gif: "gif" } as Record<string, string>)[ext] ?? "jpeg")}`
  const picked: Picked = {
    key: r.key,
    uri,
    name,
    type,
    size: 0,
    kind: kindOfType(type),
    width: r.width,
    height: r.height,
    ...(r.video ? { durationMs: r.durationMs } : {}),
  }
  albumOnly([picked])
  return picked
}

// ── voice ─────────────────────────────────────────────────────────────────────────────────────────

/** Starts the microphone; false when it isn't allowed. */
export const startRecording = async () => {
  const perm = await One.Audio.requestRecordingPermission()
  if (perm !== "granted") return false
  // A sticker's sound may still hold the one player.
  await One.Audio.stop().catch(() => {})
  await One.Audio.startRecording()
  return true
}

/** Ends the recording as a voice message with its waveform; null when cancelled. */
export const stopRecording = async (send: boolean): Promise<Picked | null> => {
  const r = await One.Audio.stopRecording()
  if (!send) return null
  const blob = await (await fetch(r.uri)).blob()
  const type = blob.type || "audio/mp4"
  return {
    key: key(r.uri),
    uri: r.uri,
    name: `voice.${type.includes("webm") ? "webm" : type.includes("ogg") ? "ogg" : "m4a"}`,
    type,
    size: r.size,
    kind: "voice",
    durationMs: r.durationMs,
    waveform: waveformFromSamples(await samplesOf(blob).catch(() => new Float32Array(0))),
  }
}

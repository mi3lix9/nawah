import type { OneProjectOptions } from "one"

export default {
  app: { name: "Nawah", scheme: "nawah" },
  web: { defaultRenderMode: "spa" },
  native: {
    app: {
      android: { applicationId: "app.nawah.one" },
      // The attach sheet: camera, recent photos, location and voice messages.
      imagePicker: { camera: "Take photos to send.", microphone: "Record videos with sound." },
      photoLibrary: { readWrite: "Show your recent photos and videos to send." },
      location: { whenInUse: "Send your location in a chat." },
      audio: { microphone: "Record voice messages." },
    },
  },
} satisfies OneProjectOptions

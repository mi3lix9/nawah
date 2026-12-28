import type { OneProjectOptions } from "one"

export default {
  app: {
    name: "Nawah",
    scheme: "nawah",
    // The home screen icon: the white mark on Nawah's teal (Android draws it as an adaptive icon).
    icon: { source: "./public/app-icon.png", backgroundColor: "#0f766e" },
  },
  web: { defaultRenderMode: "spa" },
  native: {
    app: {
      // The mark in its teal disc on the page's own color; without it Android draws the white mark on white.
      splash: {
        source: "./public/maskable-icon-512x512.png",
        backgroundColor: "#ffffff",
        width: 160,
        dark: { backgroundColor: "#0a0a0a" },
      },
      android: { applicationId: "app.nawah.one" },
      // The attach sheet: camera, recent photos, location and voice messages.
      imagePicker: { camera: "Take photos to send.", microphone: "Record videos with sound." },
      photoLibrary: { readWrite: "Show your recent photos and videos to send." },
      // Status rules (places): arrive / leave only; the pins never leave the phone.
      location: {
        whenInUse: "Send your location in a chat.",
        alwaysAndWhenInUse:
          "Change your Nawah status when you arrive at or leave places you choose. Your location never leaves this phone.",
        background: true,
      },
      audio: { microphone: "Record voice messages." },
    },
  },
} satisfies OneProjectOptions

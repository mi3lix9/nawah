import type { OneProjectOptions } from "one"

export default {
  app: {
    name: "Nawah",
    scheme: "nawah",
    // The home screen icon: Nawah's bubble on white (Android has its own below).
    icon: { source: "./public/app-icon.png", backgroundColor: "#ffffff" },
  },
  web: { defaultRenderMode: "spa" },
  native: {
    app: {
      // The bubble on the page's own color. Android cuts the picture to a circle, so it is the padded one.
      splash: {
        source: "./public/android-icon.png",
        backgroundColor: "#ffffff",
        width: 200,
        dark: { backgroundColor: "#0a0a0a" },
      },
      ios: {
        bundleId: "app.nawah.one",
        tablet: true,
        assetCatalog: "./native/ios/Tabs.xcassets",
        // An iPhone turns too (Android's window does by itself, so not `orientation`, which is for both).
        infoPlist: {
          UISupportedInterfaceOrientations: [
            "UIInterfaceOrientationPortrait",
            "UIInterfaceOrientationLandscapeLeft",
            "UIInterfaceOrientationLandscapeRight",
          ],
        },
      },
      android: {
        applicationId: "app.nawah.one",
        // Padded for the shape each phone cuts; the plain mark is for themed icons.
        adaptiveIcon: {
          foreground: "./public/android-icon.png",
          backgroundColor: "#ffffff",
          monochrome: "./public/android-icon-mono.png",
        },
      },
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

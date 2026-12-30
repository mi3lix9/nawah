import { existsSync } from "node:fs"
import { join } from "node:path"
import type { OneProjectOptions } from "one"

// Notifications (specs/bot-summaries/PUSH.md, Phones): on Android when the publisher's Firebase file is here (never in
// Git), on an iPhone when asked for, since it takes a paid Apple account. Without them the app asks nobody.
const google = existsSync(join(import.meta.dirname, "google-services.json"))
const push = google || process.env.NAWAH_IOS_PUSH === "1"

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
      ...(push
        ? {
            notifications: {
              push,
              apsEnvironment:
                process.env.NAWAH_IOS_PUSH_ENVIRONMENT === "production"
                  ? ("production" as const)
                  : ("development" as const),
            },
          }
        : {}),
      android: {
        applicationId: "app.nawah.one",
        ...(google ? { googleServicesFile: "./google-services.json" } : {}),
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
    // Shows one notification a chat, also while the app is closed.
    ...(google ? { androidModules: { sources: [], dependencies: ["./native/android/push/nawah-push.aar"] } } : {}),
  },
} satisfies OneProjectOptions

declare namespace NodeJS {
  interface ProcessEnv {
    /** "1" runs the in-memory fake backend on web; "0" runs the real server on native (native defaults to the fake). */
    ONE_PUBLIC_NAWAH_FAKE?: string
    /** The Nawah server; web defaults to its own origin, native to the emulator's host (http://10.0.2.2:4410). */
    ONE_PUBLIC_NAWAH_URL?: string
    /** "1" for an app store: no community templates and no import from GitHub. Left out on the web. */
    ONE_PUBLIC_NAWAH_STORE?: string
  }
}

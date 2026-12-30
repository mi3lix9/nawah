declare namespace NodeJS {
  interface ProcessEnv {
    /** "1" runs the in-memory fake backend on web; "0" runs the real server on native (native defaults to the fake). */
    ONE_PUBLIC_NAWAH_FAKE?: string
    /** The Nawah server; web defaults to its own origin, native to the emulator's host (http://10.0.2.2:4410). */
    ONE_PUBLIC_NAWAH_URL?: string
    /** The relay that reaches this app's phones for servers without its keys: whoever publishes the app runs it. */
    ONE_PUBLIC_NAWAH_RELAY?: string
  }
}

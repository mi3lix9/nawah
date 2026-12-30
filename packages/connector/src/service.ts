/** Text of the background-service definitions `install-service` writes or prints. */
export interface ServiceSpec {
  /** Absolute path of the Node or Bun binary that runs the connector. */
  readonly runtime: string
  /** Absolute path of the connector entry script (`bin.ts`, or the npm package's file). */
  readonly script: string
  /** Keeps the T3 CLI and the runtime findable: a service does not get the login shell's PATH. */
  readonly path: string
}

/** `%` and `$` are expanded by systemd; a word with whitespace or quotes must be in double quotes. */
const escape = (text: string) => text.replace(/%/g, "%%").replace(/\$/g, "$$$$")
const quote = (text: string) => `"${escape(text).replace(/[\\"]/g, "\\$&")}"`
const word = (text: string) => (/[\s"'\\]/.test(text) ? quote(text) : escape(text))

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

export const SERVICE_NAME = "nawah-connector"
export const LAUNCHD_LABEL = "app.nawah.connector"

export const systemdUnit = ({ runtime, script, path }: ServiceSpec) => `[Unit]
Description=Nawah connector (links this computer's T3 Code to Nawah)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=${word(runtime)} ${word(script)} start
Environment=${quote(`PATH=${path}`)}
Restart=on-failure
# 78: the link was removed or is missing; restarting cannot help until connect is run again.
RestartPreventExitStatus=78
RestartSec=5

[Install]
WantedBy=default.target
`

export const launchdPlist = ({ runtime, script, path }: ServiceSpec) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LAUNCHD_LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(runtime)}</string><string>${xml(script)}</string><string>start</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${xml(path)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict>
</plist>
`

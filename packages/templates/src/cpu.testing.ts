/** Milliseconds of processor time `run` used. Unlike the clock, a busy machine doesn't add to it. */
export const cpuMs = (run: () => void): number => {
  const from = process.cpuUsage()
  run()
  const used = process.cpuUsage(from)
  return (used.user + used.system) / 1000
}

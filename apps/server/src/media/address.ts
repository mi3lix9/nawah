const v4 = (s: string): Array<number> | null => {
  const parts = s.split(".")
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) return null
  return parts.map(Number)
}

/** The 16 bytes of an IPv6 address (a trailing dotted quad and a `%zone` allowed), or null. */
const v6 = (input: string): Array<number> | null => {
  let s = input.split("%")[0]!
  const tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/)?.[1]
  if (tail) {
    const q = v4(tail)
    if (!q) return null
    s = s.slice(0, -tail.length) + ((q[0]! << 8) | q[1]!).toString(16) + ":" + ((q[2]! << 8) | q[3]!).toString(16)
  }
  const halves = s.split("::")
  if (halves.length > 2) return null
  const side = (h: string) => (h === "" ? [] : h.split(":"))
  const head = side(halves[0]!)
  const rest = halves.length === 2 ? side(halves[1]!) : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...rest]
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return null
  return groups.flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255])
}

const blockedV4 = ([a, b, c]: ReadonlyArray<number>): boolean =>
  a === 0 || // "this" network
  a === 10 ||
  (a === 100 && b! >= 64 && b! <= 127) || // CGNAT
  a === 127 ||
  (a === 169 && b === 254) || // link-local, with the cloud metadata address
  (a === 172 && b! >= 16 && b! <= 31) ||
  (a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF protocol assignments, TEST-NET-1
  (a === 192 && b === 168) ||
  (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || // benchmarking, TEST-NET-2
  (a === 203 && b === 0 && c === 113) || // TEST-NET-3
  a! >= 224 // multicast, reserved, broadcast

/**
 * True for any address an image fetch must never reach: loopback, private, link-local, CGNAT, metadata, multicast and
 * reserved ranges, IPv4 and IPv6, including IPv4 hidden inside IPv6 (mapped, NAT64, 6to4). Not an IP: blocked.
 */
export const isBlockedAddress = (ip: string): boolean => {
  const four = v4(ip)
  if (four) return blockedV4(four)
  const b = v6(ip)
  if (!b) return true
  const zero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0)
  if (zero(0, 10) && b[10] === 255 && b[11] === 255) return blockedV4(b.slice(12)) // ::ffff:a.b.c.d
  if (zero(0, 12)) return true // ::, ::1 and the deprecated IPv4-compatible form
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zero(4, 12)) return blockedV4(b.slice(12)) // NAT64
  if (b[0] === 0x20 && b[1] === 0x02) return blockedV4(b.slice(2, 6)) // 6to4
  if (b[0] === 0x20 && b[1] === 0x01 && ((b[2] === 0 && b[3] === 0) || (b[2] === 0x0d && b[3] === 0xb8))) return true // Teredo, documentation
  if ((b[0]! & 0xfe) === 0xfc) return true // unique local
  if (b[0] === 0xfe && (b[1]! & 0xc0) !== 0x40) return true // link-local fe80::/10 and site-local fec0::/10
  return b[0] === 0xff // multicast
}

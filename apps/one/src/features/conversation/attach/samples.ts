/**
 * Native has no audio decoder in JS, so the waveform follows the size of the AAC file's 1 KB slices: louder speech
 * encodes to more varied bytes. shortcut: an approximation; decode with a native module if bars look off.
 */
export const samplesOf = async (blob: Blob): Promise<Float32Array> => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const slice = 1024
  const out = new Float32Array(Math.ceil(bytes.length / slice))
  for (let i = 0; i < out.length; i++) {
    let sum = 0
    const end = Math.min(bytes.length, (i + 1) * slice)
    for (let j = i * slice; j < end; j++) sum += Math.abs(bytes[j]! - 128)
    out[i] = sum / (end - i * slice) / 128
  }
  const min = Math.min(...out)
  return out.map((x) => x - min)
}

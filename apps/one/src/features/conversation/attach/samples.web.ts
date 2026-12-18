/** The recording's first channel, decoded by the browser. */
export const samplesOf = async (blob: Blob): Promise<Float32Array> => {
  const ctx = new AudioContext()
  try {
    return (await ctx.decodeAudioData(await blob.arrayBuffer())).getChannelData(0)
  } catch {
    return new Float32Array(0)
  } finally {
    void ctx.close()
  }
}

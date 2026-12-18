// The browser draws video: a still from the file for album tiles, the native controls in the viewer.
export const VideoThumb = ({ url }: { url: string | null }) =>
  url ? (
    <video src={`${url}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full bg-black object-cover" />
  ) : (
    <div className="h-full w-full bg-black" />
  )

export const VideoPlayer = ({ url }: { url: string }) => (
  <video src={url} controls autoPlay playsInline className="max-h-full max-w-full" />
)

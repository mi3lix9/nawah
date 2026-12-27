import { startRecording, stopRecording } from "./pick.ts"
import { voiceRecorder } from "./recorder.ts"

/** The device has one microphone: a voice message and a sticker's sound take turns on it. */
export const mic = voiceRecorder({ start: startRecording, stop: stopRecording })

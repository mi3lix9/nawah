import { Layer } from "effect"
import { MuteExceptionsService } from "./MuteExceptionsService.ts"
import { PushDevices } from "./PushDevices.ts"
import { PushRelay } from "./PushRelay.ts"
import { PushSender } from "./PushSender.ts"
import { PushService } from "./PushService.ts"

/** Push for `AppLayer`: devices, sending, `PushService.notify` and the exceptions to mute. `PushQueue` sits lower. */
export const PushLayer = Layer.mergeAll(
  PushDevices.layer,
  PushRelay.layer.pipe(Layer.provideMerge(PushSender.layer)),
  PushService.layer,
  MuteExceptionsService.layer,
)

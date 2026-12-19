// deno-lint-ignore-file
/* eslint-disable */
// biome-ignore: needed import
import type { OneRouter } from 'one'

declare module 'one' {
  export namespace OneRouter {
    export interface __routes<T extends string = string> extends Record<string, unknown> {
      StaticRoutes:
        | `/(tabs)/contacts`
        | `/(tabs)/settings`
        | `/(tabs)`
        | `/`
        | `/contacts`
        | `/kit`
        | `/me`
        | `/settings`
      DynamicRoutes:
        | `/c/${OneRouter.SingleRoutePart<T>}`
        | `/g/${OneRouter.SingleRoutePart<T>}/r/${OneRouter.SingleRoutePart<T>}`
        | `/g/${OneRouter.SingleRoutePart<T>}`
        | `/join/${OneRouter.SingleRoutePart<T>}`
        | `/settings/${OneRouter.SingleRoutePart<T>}`
        | `/t/${OneRouter.SingleRoutePart<T>}`
      DynamicRouteTemplate:
        | `/c/[conversationId]`
        | `/g/[groupId]/r/[roomId]`
        | `/g/[groupId]`
        | `/join/[code]`
        | `/settings/[page]`
        | `/t/[rootId]`
      IsTyped: true
      RouteTypes: {
        "/c/[conversationId]": RouteInfo<{ "conversationId": string }, "/c/[conversationId]">
        "/g/[groupId]": RouteInfo<{ "groupId": string }, "/g/[groupId]">
        "/g/[groupId]/r/[roomId]": RouteInfo<{ "groupId": string; "roomId": string }, "/g/[groupId]/r/[roomId]">
        "/join/[code]": RouteInfo<{ "code": string }, "/join/[code]">
        "/settings/[page]": RouteInfo<{ "page": string }, "/settings/[page]">
        "/t/[rootId]": RouteInfo<{ "rootId": string }, "/t/[rootId]">
      }
    }
  }
}

type RouteInfo<Params extends object, Path extends string> = {
  Params: Params
  LoaderProps: import('one').LoaderProps<Params, OneRouter.LoaderSearchParams<Path>>
}
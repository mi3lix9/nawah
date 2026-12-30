// deno-lint-ignore-file
/* eslint-disable */
// biome-ignore: needed import
import type { OneRouter } from 'one'

declare module 'one' {
  export namespace OneRouter {
    export interface __routes<T extends string = string> extends Record<string, unknown> {
      StaticRoutes:
        | `/`
        | `/child-safety`
        | `/company`
        | `/contacts`
        | `/delete-account`
        | `/feed`
        | `/inbox`
        | `/kit`
        | `/me`
        | `/privacy`
        | `/rules`
        | `/settings`
        | `/stories`
        | `/support`
        | `/terms`
      DynamicRoutes:
        | `/bots/t/${OneRouter.SingleRoutePart<T>}`
        | `/c/${OneRouter.SingleRoutePart<T>}`
        | `/ch/${OneRouter.SingleRoutePart<T>}`
        | `/cj/${OneRouter.SingleRoutePart<T>}`
        | `/contacts/${OneRouter.SingleRoutePart<T>}`
        | `/feed/${OneRouter.SingleRoutePart<T>}`
        | `/g/${OneRouter.SingleRoutePart<T>}/ch/${OneRouter.SingleRoutePart<T>}`
        | `/g/${OneRouter.SingleRoutePart<T>}/r/${OneRouter.SingleRoutePart<T>}`
        | `/g/${OneRouter.SingleRoutePart<T>}/settings/${string}`
        | `/g/${OneRouter.SingleRoutePart<T>}/settings`
        | `/g/${OneRouter.SingleRoutePart<T>}`
        | `/join/${OneRouter.SingleRoutePart<T>}`
        | `/settings/${OneRouter.SingleRoutePart<T>}/${OneRouter.SingleRoutePart<T>}/${OneRouter.SingleRoutePart<T>}`
        | `/settings/${OneRouter.SingleRoutePart<T>}/${OneRouter.SingleRoutePart<T>}`
        | `/settings/${OneRouter.SingleRoutePart<T>}`
        | `/stickers/${OneRouter.SingleRoutePart<T>}`
        | `/t/${OneRouter.SingleRoutePart<T>}`
        | `/u/${OneRouter.SingleRoutePart<T>}`
      DynamicRouteTemplate:
        | `/bots/t/[templateId]`
        | `/c/[conversationId]`
        | `/ch/[channelId]`
        | `/cj/[code]`
        | `/contacts/[personId]`
        | `/feed/[channelId]`
        | `/g/[groupId]/ch/[channelId]`
        | `/g/[groupId]/r/[roomId]`
        | `/g/[groupId]/settings/[...page]`
        | `/g/[groupId]/settings`
        | `/g/[groupId]`
        | `/join/[code]`
        | `/settings/[page]/[id]/[rule]`
        | `/settings/[page]/[id]`
        | `/settings/[page]`
        | `/stickers/[packId]`
        | `/t/[rootId]`
        | `/u/[code]`
      IsTyped: true
      RouteTypes: {
        "/bots/t/[templateId]": RouteInfo<{ "templateId": string }, "/bots/t/[templateId]">
        "/c/[conversationId]": RouteInfo<{ "conversationId": string }, "/c/[conversationId]">
        "/ch/[channelId]": RouteInfo<{ "channelId": string }, "/ch/[channelId]">
        "/cj/[code]": RouteInfo<{ "code": string }, "/cj/[code]">
        "/contacts/[personId]": RouteInfo<{ "personId": string }, "/contacts/[personId]">
        "/feed/[channelId]": RouteInfo<{ "channelId": string }, "/feed/[channelId]">
        "/g/[groupId]": RouteInfo<{ "groupId": string }, "/g/[groupId]">
        "/g/[groupId]/ch/[channelId]": RouteInfo<{ "groupId": string; "channelId": string }, "/g/[groupId]/ch/[channelId]">
        "/g/[groupId]/r/[roomId]": RouteInfo<{ "groupId": string; "roomId": string }, "/g/[groupId]/r/[roomId]">
        "/g/[groupId]/settings": RouteInfo<{ "groupId": string }, "/g/[groupId]/settings">
        "/g/[groupId]/settings/[...page]": RouteInfo<{ "groupId": string; "page": string[] }, "/g/[groupId]/settings/[...page]">
        "/join/[code]": RouteInfo<{ "code": string }, "/join/[code]">
        "/settings/[page]": RouteInfo<{ "page": string }, "/settings/[page]">
        "/settings/[page]/[id]": RouteInfo<{ "page": string; "id": string }, "/settings/[page]/[id]">
        "/settings/[page]/[id]/[rule]": RouteInfo<{ "page": string; "id": string; "rule": string }, "/settings/[page]/[id]/[rule]">
        "/stickers/[packId]": RouteInfo<{ "packId": string }, "/stickers/[packId]">
        "/t/[rootId]": RouteInfo<{ "rootId": string }, "/t/[rootId]">
        "/u/[code]": RouteInfo<{ "code": string }, "/u/[code]">
      }
    }
  }
}

type RouteInfo<Params extends object, Path extends string> = {
  Params: Params
  LoaderProps: import('one').LoaderProps<Params, OneRouter.LoaderSearchParams<Path>>
}
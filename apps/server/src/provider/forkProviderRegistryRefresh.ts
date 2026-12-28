import * as Effect from "effect/Effect";

/** Claim and launch together so an interrupted owner leaves no unsettled completion behind. */
export const forkClaimSharedRefresh = Effect.uninterruptibleMask;

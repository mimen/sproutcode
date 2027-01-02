interface Route {
  readonly key: string;
  readonly name: string;
  readonly params?: object | undefined;
}

/** A link to the Inbox that waits on the root stack to be handed to the Inbox's tab. */
export function splitForkInboxLink<R extends Route, S extends { readonly routes: readonly R[] }>(
  state: S,
  hasTab: boolean,
) {
  // Without the list under it there is no tab to hand over to.
  const link =
    hasTab && state.routes.some((route) => route.name === "Home")
      ? state.routes.findLast((route) => route.name === "ForkInbox")
      : undefined;
  return {
    link,
    shown: link
      ? { ...state, routes: state.routes.filter((route) => route.name !== "ForkInbox") }
      : state,
  };
}

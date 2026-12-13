/** The local, ephemeral table of the wake-up targets of one client. Both clients use it: only the key differs ((project, actor) for Claude sessions, project for ChatGPT tabs). Nothing here is sent to NOMOS. */
export function createRouteTable<Endpoint>() {
  const routes = new Map<string, Endpoint>();
  return {
    /** Registering again replaces the previous endpoint of that key, and says which one it replaced. */
    register(key: string, endpoint: Endpoint): Endpoint | undefined {
      const replaced = routes.get(key);
      routes.set(key, endpoint);
      return replaced;
    },
    get: (key: string): Endpoint | undefined => routes.get(key),
    /** Drops the routes whose endpoint matches, and only those: a late close of a replaced endpoint cannot break the new one. */
    invalidate(matches: (endpoint: Endpoint, key: string) => boolean): string[] {
      const gone = [...routes].filter(([key, endpoint]) => matches(endpoint, key)).map(([key]) => key);
      for (const key of gone) routes.delete(key);
      return gone;
    },
    keys: (): string[] => [...routes.keys()],
  };
}
export type RouteTable<Endpoint> = ReturnType<typeof createRouteTable<Endpoint>>;

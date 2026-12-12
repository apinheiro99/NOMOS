import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

const LIVE = new Set(["projects", "workflows", "actors", "audit"]);

/** What agents change elsewhere is read again every 5 seconds; static data (config, template, agents, build) is not. It holds while a person is typing. */
export function useLive() {
  const queries = useQueryClient();
  useEffect(() => {
    const held = () => document.hidden || document.querySelector("dialog[open]") !== null || document.activeElement?.matches("form *, input:not([type=checkbox])") === true;
    const timer = setInterval(() => {
      if (held()) return;
      void queries.invalidateQueries({ predicate: (q) => LIVE.has(String(q.queryKey[0])) && q.state.data !== undefined }, { cancelRefetch: false });
    }, 5000);
    return () => clearInterval(timer);
  }, [queries]);
}

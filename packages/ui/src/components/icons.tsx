const PATHS = {
  overview: "M4 13h6V4H4zM14 20h6V11h-6zM4 20h6v-3H4zM14 7h6V4h-6z",
  projects: "M3 7h7l2 2h9v10H3z",
  workflow: "M5 5h4v4H5zM15 15h4v4h-4zM7 9v6a2 2 0 0 0 2 2h6M15 5h4v4h-4zM9 7h6",
  actors: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-4 3-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M18 14c2 1 3 3 3 6",
  versions: "M6 3v18M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6M18 8c0 6-12 3-12 9",
  templates: "M5 3h14v18H5zM8 8h8M8 12h8M8 16h4",
  audit: "M9 3h6v4H9zM9 5H5v16h14V5h-4M8 14l3 3 5-6",
  system: "M4 5h16v6H4zM4 13h16v6H4zM8 8h.01M8 16h.01",
  config: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4",
  connectors: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
  guard: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z",
  effect: "M13 2L5 14h6l-1 8 9-13h-6z",
  state: "M4 8h16v8H4z",
  warning: "M12 4l9 16H3zM12 10v4M12 17h.01",
  check: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8 12l3 3 5-6",
  undo: "M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6",
  redo: "M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  plus: "M12 5v14M5 12h14",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  bell: "M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0",
  pills: "M10 21a5 5 0 0 1-7-7l11-11a5 5 0 0 1 7 7zM8.5 8.5l7 7",
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

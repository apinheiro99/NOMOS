import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = "http://127.0.0.1:8800";

export default defineConfig({
  plugins: [react()],
  // The server's content policy has no data: source, so nothing may be inlined.
  build: { assetsInlineLimit: 0 },
  server: { proxy: { "/api": server, "/readyz": server } },
});

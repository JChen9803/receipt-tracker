import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The Express server (server/index.ts) runs Vite in middleware mode, so the
// API and the React app share one port in development. No proxy needed.
export default defineConfig({
  root: "client",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
});

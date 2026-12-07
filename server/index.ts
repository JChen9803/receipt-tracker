/** Starts the server. In development Vite serves the React app from the same port
 * with hot reload; in production (NODE_ENV=production) the built client/dist is served. */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createApp } from "./app.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT ?? 5000);
const production = process.env.NODE_ENV === "production";

// DATA_DIR and UPLOAD_DIR move the database and photos, e.g. to try changes on a copy.
const { app, close } = createApp({
  dbPath: join(resolve(process.env.DATA_DIR ?? join(root, "data")), "receipts.db"),
  uploadDir: resolve(process.env.UPLOAD_DIR ?? join(root, "uploads")),
});

if (production) {
  const dist = join(root, "client", "dist");
  if (!existsSync(join(dist, "index.html"))) {
    console.error("client/dist is missing. Run `npm run build` first.");
    process.exit(1);
  }
  app.use(express.static(dist, { index: false }));
  app.get("/{*path}", (_req, res) => res.sendFile(join(dist, "index.html"))); // client-side routes
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({ server: { middlewareMode: true }, appType: "spa" });
  app.use(vite.middlewares);
}

const server = app.listen(port, () => {
  console.log(`Receipt Tracker running at http://localhost:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void close().finally(() => process.exit(0));
  });
}

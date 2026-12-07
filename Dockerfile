# Receipt Tracker: one container serving the API and the built React app on port 5000.
# Receipts live in two volumes, /app/data (SQLite) and /app/uploads (photos); nothing personal is in the image.
# Build with --build-arg DEMO_ONLY=on for the public demo image (ghcr.io/<owner>/receipt-tracker:demo):
# no accounts and no sign-in page, just the demo with its made-up receipts.

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=5000
WORKDIR /app
COPY --from=build /app/package.json /app/tsconfig.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/shared ./shared
COPY --from=build /app/server ./server
COPY --from=build /app/client/dist ./client/dist
RUN mkdir -p data uploads && chown node:node data uploads
# Runs as the unprivileged "node" user by default; TrueNAS overrides this with its apps user (568).
USER node
EXPOSE 5000
VOLUME ["/app/data", "/app/uploads"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:5000/api/auth/session').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# Last, so the normal and demo images share every layer above.
ARG DEMO_ONLY=off
ENV DEMO_ONLY=$DEMO_ONLY
CMD ["node", "--import", "tsx", "server/index.ts"]

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/dashboard/package.json packages/dashboard/
COPY packages/plugin/package.json packages/plugin/
COPY packages/mcp/package.json packages/mcp/
RUN npm ci --no-audit --no-fund
COPY . .
RUN find packages -name '*.tsbuildinfo' -delete && rm -rf packages/*/dist && npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/packages/server/package.json ./packages/server/package.json
COPY --from=build /app/packages/server/dist ./packages/server/dist
ENV NODE_ENV=production \
    OAC_DATA_DIR=/app/data \
    CHROMIUM_PATH=/usr/bin/chromium
EXPOSE 8787
VOLUME ["/app/data"]
CMD ["node", "packages/server/dist/index.js"]

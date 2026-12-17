FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/dashboard/package.json packages/dashboard/
COPY packages/plugin/package.json packages/plugin/
COPY packages/mcp/package.json packages/mcp/
COPY packages/dsh-plugin/package.json packages/dsh-plugin/
RUN npm ci --no-audit --no-fund
COPY . .
RUN find packages -name '*.tsbuildinfo' -delete && rm -rf packages/*/dist && npm run build

FROM node:24-bookworm-slim
WORKDIR /app
# 浏览器模式需要 Chromium（站点反爬必须由真实浏览器执行 JS 挑战）。
# 中国大陆服务器可传 --build-arg APT_MIRROR=mirrors.cloud.tencent.com 加速构建。
ARG APT_MIRROR=deb.debian.org
RUN sed -i "s|deb.debian.org|${APT_MIRROR}|g" /etc/apt/sources.list.d/debian.sources \
    && apt-get -o Acquire::ForceIPv4=true update \
    && apt-get -o Acquire::ForceIPv4=true install -y --no-install-recommends chromium fontconfig fonts-liberation fonts-noto-cjk ca-certificates gosu \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system app \
    && useradd --system --gid app --home-dir /tmp --shell /usr/sbin/nologin app \
    && mkdir -p /app/data \
    && chown app:app /app/data
COPY deploy/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/packages/server/package.json ./packages/server/package.json
COPY --from=build /app/packages/server/dist ./packages/server/dist
ENV NODE_ENV=production \
    OAC_DATA_DIR=/app/data \
    CHROMIUM_PATH=/usr/bin/chromium \
    HOME=/tmp \
    XDG_CACHE_HOME=/tmp/.cache
EXPOSE 8787
VOLUME ["/app/data"]
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "packages/server/dist/index.js"]

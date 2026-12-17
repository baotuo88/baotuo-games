# Pin OpenGame independently from the API image. Override OPEN_GAME_REF with a
# tested immutable commit SHA when building the bridge image.
ARG OPEN_GAME_REPO=https://github.com/nexu-io/opengame.git
ARG OPEN_GAME_REF=020b931b7f74a6dec20cd546a1f70a322748a5ca
ARG NODE_IMAGE=node:26.11.1-bookworm-slim

FROM ${NODE_IMAGE} AS opengame-build
ARG OPEN_GAME_REPO
ARG OPEN_GAME_REF
WORKDIR /app/opengame
RUN apt-get update && apt-get install -y --no-install-recommends git git-lfs ca-certificates \
 && git lfs install --system \
 && git init \
 && git remote add origin "${OPEN_GAME_REPO}" \
 && git fetch --depth=1 origin "${OPEN_GAME_REF}" \
 && git checkout --detach FETCH_HEAD \
 && git lfs install --local \
 && git lfs pull --exclude="*" --include="docs/README/games/**,docs/repository-media.json" \
 && npm ci --no-audit --no-fund \
 && npm run build:studio \
 && rm -rf /var/lib/apt/lists/* /root/.npm

FROM ${NODE_IMAGE} AS bridge
RUN apt-get update && apt-get install -y --no-install-recommends tini chromium ffmpeg fonts-noto-cjk fonts-noto-color-emoji \
 && groupadd --system --gid 10001 bridge-data \
 && useradd --system --uid 10001 --gid bridge-data --home-dir /app/opengame-data/home --shell /usr/sbin/nologin bridge \
 && mkdir -p /app/opengame-data/home /app/opengame-data/tmp /app/opengame-data/workspace \
 && chown -R bridge:bridge-data /app/opengame-data \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY --from=opengame-build --chown=bridge:bridge-data /app/opengame ./opengame
ENV NODE_ENV=production PORT=3100 OPENGAME_ENTRY=/app/opengame \
    HYPERFRAMES_BROWSER_PATH=/usr/bin/chromium \
    HYPERFRAMES_FFMPEG_PATH=/usr/bin/ffmpeg \
    HYPERFRAMES_FFPROBE_PATH=/usr/bin/ffprobe \
    HYPERFRAMES_RENDER_DETACHED=1 \
    MOTION_DATA_DIR=/app/opengame-data/workspace
USER bridge:bridge-data
EXPOSE 3100
ENTRYPOINT ["tini", "--"]
CMD ["node", "--experimental-strip-types", "src/index.ts"]

# Baotu OpenGame MCP bridge

This image exposes OpenGame's stdio MCP server over a small authenticated HTTP JSON-RPC bridge. It is intended for a private Compose network only; do not publish port 3100 to the Internet.

## Build and runtime

The Dockerfile builds a self-contained image from a pinned OpenGame ref: it checks out the source, fetches only the Git LFS reference assets needed by game/MCP workflows (not the full reference video library), builds Studio, and installs Chromium/FFmpeg/CJK fonts and production dependencies. The default OpenGame ref is the verified commit `020b931b7f74a6dec20cd546a1f70a322748a5ca`; the current upstream deployment pins Node `26.11.1` (its package engine range is `>=22.18.0`). Only change to another reviewed ref after the compatibility workflow passes. Override `OPEN_GAME_REPO`, `OPEN_GAME_REF`, and `NODE_IMAGE` at build time. `MCP_ARGS` is a comma-separated argument list, for example `--experimental-strip-types,mcp.ts`. Runtime data is mounted at `/app/opengame-data`.

## Endpoints

- `MOTION_BIND_HOST` / `MOTION_PORT`: an HTTP listener bound to loopback only. The MCP-only image does not enable the full OpenGame Studio server or expose its preview UI.
- `GET /health`: bridge and child-process health; no secret is returned.
- `POST /rpc`: one JSON-RPC request or the `notifications/initialized` notification. A request must carry `Authorization: Bearer <MCP_AUTH_TOKEN>` when a token is configured.
- `POST /restart`: restart the child MCP process; it has the same authentication requirement.

The bridge serializes JSON-RPC calls because a stdio MCP subprocess represents a single protocol session. Initialize each session with a fresh child by calling `/restart`, then send `initialize`, `notifications/initialized`, and subsequent calls. It limits request and stdout frame size, enforces timeouts, rejects in-flight requests on subprocess exit, and attempts to restart the subprocess on the next request.

## Configuration

- `HOST` / `PORT`: HTTP listener, default `0.0.0.0:3100`.
- `MCP_COMMAND` / `MCP_ARGS`: child executable and comma-separated argv.
- `MOTION_DATA_DIR`: forwarded to the child process; mount it to a persistent writable volume.
- `MCP_AUTH_TOKEN`: optional Bearer authentication secret; production Compose configuration requires it.
- `MCP_MAX_BODY_BYTES`: HTTP request body limit, default 8 MiB.
- `MCP_MAX_RESPONSE_BYTES`: one stdio stdout response-frame limit, default 32 MiB.
- `MCP_TIMEOUT_MS`: child request timeout, default 120 seconds.

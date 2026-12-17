# 宝拓游戏（Baotu Game）

面向 AI 游戏创作的全栈 Web 平台：在浏览器后台配置 AI Agent、管理 Skills、创建并验证游戏、一键触发 Docker 镜像自动构建。基于 OpenGame 的 MCP 工具链与 Game-as-Code 理念重塑为可自托管的云端控制台。

## 功能总览

- **AI Agent 后台配置**：支持 OpenAI 兼容（DeepSeek / OpenAI / Qwen / 自建网关）、Anthropic Claude、本地 CLI 三类适配器，支持连接测试与密钥脱敏展示。
- **Skills 管理**：从 GitHub 安装、ZIP 上传、检查更新、一键更新；安装后自动热重启 MCP，无需重启容器。
- **游戏项目**：通过 OpenGame MCP（`openmotion_game_*`）创建工程，Agent 生成开发计划，支持校验、发布、任意 MCP 工具调用与运行日志。
- **GitHub Actions 自动构建**：后台按钮触发 workflow，构建前后端镜像并推送 GHCR，实时同步运行状态。
- **Docker Compose 一键部署**：`api` + `web`（Nginx 反向代理与静态托管），数据与 Skills 通过卷持久化。
- **工作区与管理员后台**：普通用户登录后在 `#/games` 查看共享项目、使用平台默认 Agent 创建游戏。管理员通过侧栏「管理员后台」或 `#/admin` 管理系统设置、Skills、Agent、MCP、游戏发布和构建。服务端按令牌校验权限。

## 目录结构

```
baotu-game/
├── backend/                 # Express + TypeScript API
│   └── src/
│       ├── routes/          # agents / skills / mcp / games / builds / settings
│       ├── services/        # Agent、Skills、MCP、构建、游戏服务
│       ├── middleware/      # 鉴权、错误处理
│       └── store.ts         # JSON 持久化（data/ 目录）
├── frontend/                # Vite + React 管理后台
│   └── src/pages/           # 总览、Agent、Skills、游戏、构建、设置
├── skills/                  # 运行期安装的 Skill 目录（卷挂载）
├── data/                    # 运行期数据（Agent、游戏、构建、设置）
├── docker-compose.yml
├── .github/workflows/docker.yml
└── .env.example
```

## 快速开始

### 本地开发

本地开发时设置随机 `ADMIN_TOKEN` 用于管理员登录。需要开放游戏工作区时，另设独立的 `USER_TOKEN` 并分发给普通用户。同一工作区内的项目和创作提示词由用户共享。

```bash
cp .env.example .env
npm install
npm run dev
```

- 后端：http://localhost:3000
- 前端：http://localhost:5173（已配置 `/api` 代理）

### Docker Compose 部署

```bash
cp .env.example .env
# 必须设置强随机 ADMIN_TOKEN；另按需填写 GITHUB_TOKEN、MCP 等配置
docker compose pull
docker compose up -d
```

默认访问地址为 http://localhost:3034 。如需使用其他对外端口，可设置 `WEB_PORT`。

### 接入独立 OpenGame MCP 服务（可选）

Compose 中的 `opengame-mcp` 使用 `opengame` profile，默认不会启动，因此原有 `docker compose up -d` 行为不变。启用后 Compose 会自动构建完整的 MCP bridge 镜像：构建阶段从 OpenGame 仓库检出固定 ref、拉取 Git LFS 文件，并用 Node 26.11.1 安装锁定依赖；运行容器时 bridge 以 stdio 启动其中的 `mcp.ts`。部署主机无需预先安装 Node/npm，也无需单独挂载源码或 node_modules。启用前请准备：

1. **选择 OpenGame 版本**：默认从官方仓库检出已核验的稳定 commit `020b931b7f74a6dec20cd546a1f70a322748a5ca`。需要升级时，先在 GitHub Actions 的 `opengame-mcp-compatibility` 工作流选择候选 ref，确认镜像构建通过，再更新 `.env` 的 `OPENGAME_REF`。
2. **设置数据目录**：`OPENGAME_DATA_PATH` 指向可写、可备份的持久化目录。源码、Git LFS 资源、Studio 静态产物与 Node 生产依赖均在 bridge 镜像构建阶段准备；部署主机无需预装 Node/npm。构建会执行上游 `npm ci` lifecycle 与 `build:studio`，请先审阅并信任锁定的 OpenGame commit。
3. **配置环境变量**：将以下变量加入项目根目录 `.env`。所有密钥用随机字符串替换，不要使用示例值。

```env
MCP_ENABLED=true
MCP_TRANSPORT=http
OPENGAME_REF=020b931b7f74a6dec20cd546a1f70a322748a5ca
MCP_URL=http://opengame-mcp:3100
OPENGAME_DATA_PATH=./opengame-data
MCP_PORT=3100
MCP_TIMEOUT_MS=120000
MCP_BRIDGE_IMAGE=ghcr.io/baotuo88/baotuo-games-mcp-bridge
MCP_BRIDGE_TAG=latest
OPENGAME_REPO=https://github.com/nexu-io/opengame.git
OPENGAME_NODE_IMAGE=node:26.11.1-bookworm-slim
# 必须使用新生成且与 ADMIN_TOKEN 不同的随机密钥
MCP_AUTH_TOKEN=替换成随机长密钥
```

4. **构建并启动独立服务**：

```bash
# 首次会从 OpenGame 仓库拉取源码/LFS 并构建 bridge 镜像
docker compose --profile opengame build opengame-mcp
docker compose --profile opengame up -d
```

`opengame-mcp` 服务通过 Compose 构建自包含镜像：检出固定的 `OPENGAME_REF`、只获取 game/MCP workflow 所需的短 Git LFS 参考文件（不下载完整参考视频库）、执行 `npm ci` 与 `build:studio`，并安装 Chromium、FFmpeg 与 CJK 字体。运行时 OpenGame `mcp.ts` 由 bridge 的 stdio 子进程启动，bridge 为每个子进程会话执行一次 `initialize` 和 `notifications/initialized`，API 再经内网 HTTP JSON-RPC 调用。MCP RPC 端口只在 Compose 内网暴露，不映射到宿主机公网；MCP-only bridge 不启动 OpenGame Studio HTTP/预览服务。若构建期 GitHub 网络不可用，可覆盖 `OPENGAME_REPO` 指向可访问的仓库镜像。

#### MCP bridge 与传输模式

- `MCP_TRANSPORT=http`：推荐生产环境。api 作为 MCP bridge 客户端连接独立容器；`MCP_URL` 必须使用 Compose 服务名，不能写 `localhost`。API 会在新会话前调用 bridge `/restart`，然后由 bridge 负责 stdio `initialize` 握手。
- `MCP_TRANSPORT=stdio`：兼容旧部署，由 api 容器按 `MCP_COMMAND`/`MCP_ARGS` 直接启动 `/app/opengame/mcp.ts`，无需 `opengame-mcp` profile。
- 修改传输方式或令牌后执行 `docker compose --profile opengame up -d`；在后台「MCP」页面可热重载并查看工具。

#### 数据卷与生命周期

`OPENGAME_DATA_PATH` 持久化游戏工程、缓存和运行数据；源码、所需 Git LFS 资源和生产依赖都包含在 bridge 镜像中。请定期备份 `opengame-data/`、`data/` 与 `skills/`；不要把密钥或用户数据提交到 Git。

#### 健康检查、日志与故障排查

```bash
docker compose --profile opengame ps
docker compose --profile opengame logs -f opengame-mcp
docker compose logs -f api
curl http://localhost:3034/api/health
```

若 `opengame-mcp` 不健康：确认 `mcp.ts` 入口、Node 版本、镜像构建日志和数据目录权限；可用 `docker compose --profile opengame exec opengame-mcp node --version` 检查运行时。API 连接失败时确认 `MCP_TRANSPORT=http`、`MCP_URL=http://opengame-mcp:3100`、认证令牌一致并处于同一个 Compose 内网。MCP-only bridge 不提供 Studio 预览 HTTP 入口。修改 OpenGame ref、Node 镜像或 Dockerfile 后必须重新构建：`docker compose --profile opengame build --pull opengame-mcp`，然后 `docker compose --profile opengame up -d --force-recreate opengame-mcp api`。

#### 安全注意事项

- 默认 profile 关闭，不会改变现有部署；启用后仅在内部网络暴露 MCP，不要添加 `ports` 映射到公网。
- `MCP_AUTH_TOKEN` 使用独立随机值并妥善保管；生产环境同时设置强随机 `ADMIN_TOKEN`，通过 HTTPS 反向代理访问 Web。
- OpenGame 数据目录通过宿主机卷以 bridge 非 root 用户写入；部署前确认目录组 GID 与容器用户组兼容，定期备份和限制宿主机目录访问。API 的 stdio 兼容模式仍按需挂载 `OPENGAME_PATH`，HTTP bridge 模式不依赖该源码卷。
- MCP 工具可读写游戏数据，谨慎安装第三方 Skill，审查日志中是否泄露令牌或敏感路径。
- Bridge Dockerfile 会在 `npm ci` 时运行 OpenGame 依赖生命周期脚本；启用前应审阅并信任所固定的上游 commit，检查其依赖与仓库代码。镜像由用户仓库 Actions 构建。

启用成功后进入「Skills」页面点击「查看工具」，应看到 `openmotion_game_*` 工具列表。

## 环境变量

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `PORT` | 后端端口 | `3000` |
| `ADMIN_TOKEN` | 管理员后台令牌，生产环境必填 | 空 |
| `USER_TOKEN` | 可选的共享游戏工作区令牌，须与管理员令牌不同 | 空（普通用户登录关闭） |
| `TRUST_PROXY_HOPS` | Express 信任的反向代理跳数；默认不信任代理头，只有在已知可信代理拓扑时设置 | `0` |
| `DATA_DIR` | 数据目录 | `./data` |
| `SKILLS_DIR` | Skills 目录 | `./skills` |
| `CORS_ORIGINS` | 允许来源，逗号分隔 | 同源 |
| `MCP_ENABLED` | 是否启用 MCP 桥接 | `false` |
| `MCP_TRANSPORT` | `stdio`（api 内启动）或 `http`（独立服务） | `stdio` |
| `MCP_URL` | HTTP 模式下 MCP 地址 | `http://opengame-mcp:3100` |
| `MCP_AUTH_TOKEN` | api 与独立 MCP 共享的令牌 | 空 |
| `MCP_COMMAND` / `MCP_ARGS` | stdio 模式启动命令与参数 | `node` / `--experimental-strip-types,/app/opengame/mcp.ts` |
| `OPENGAME_REPO` | OpenGame Git 仓库（bridge 镜像构建时使用） | `https://github.com/nexu-io/opengame.git` |
| `OPENGAME_REF` | 要在 bridge 镜像中构建的 OpenGame 分支、tag 或 commit SHA | `020b931b7f74a6dec20cd546a1f70a322748a5ca` |
| `OPENGAME_NODE_IMAGE` | Bridge 构建使用的 Node 基础镜像 | `node:26.11.1-bookworm-slim` |
| `OPENGAME_DATA_PATH` | OpenGame 数据持久化路径 | `./opengame-data` |
| `MCP_BRIDGE_IMAGE` / `MCP_BRIDGE_TAG` | 独立 bridge 镜像与标签 | `ghcr.io/baotuo88/baotuo-games-mcp-bridge:latest` |
| `OPENGAME_MCP_COMMAND` / `OPENGAME_MCP_ARGS` | bridge 启动的 OpenGame stdio 命令与参数 | `node` / `--experimental-strip-types,mcp.ts` |
| `MCP_PORT` | 独立 MCP 容器监听端口 | `3100` |
| `MOTION_DATA_DIR` | OpenGame 数据目录（容器内） | `/app/opengame-data` |
| `MCP_TIMEOUT_MS` | HTTP 请求和 OpenGame 子进程的超时（毫秒） | `120000` |
| `MCP_MAX_BODY_BYTES` | Bridge HTTP 请求体大小上限（字节） | `8388608` |
| `MCP_MAX_RESPONSE_BYTES` | Bridge stdio 单响应帧大小上限（字节） | `33554432` |
| `GITHUB_TOKEN` | 触发 Actions / 查询状态 | 空 |
| `GITHUB_OWNER` / `GITHUB_REPO` | 目标仓库 | 空 |
| `GITHUB_WORKFLOW` | workflow 文件名 | `docker.yml` |
| `IMAGE_PREFIX` | 镜像前缀 | `ghcr.io/your-name/baotu-game` |

Agent 的 API Key 通过后台写入 `data/agents.json`（接口返回自动脱敏）。也支持在 Key 字段填写 `env:VAR_NAME`，从服务端环境变量读取，避免明文落盘。

## 核心 API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/overview` | 平台统计与状态 |
| GET | `/api/diagnostics` | 目录可写性、资源计数、Node 版本 |
| GET/POST | `/api/agents` | Agent 列表 / 创建 |
| PUT/DELETE | `/api/agents/:id` | 更新 / 删除 |
| POST | `/api/agents/:id/test` | 连接测试 |
| POST | `/api/agents/:id/chat` | 多轮对话（Web 调试） |
| GET | `/api/skills` | Skill 列表 |
| POST | `/api/skills/install` | 从 GitHub 安装 |
| POST | `/api/skills/upload` | 上传 ZIP |
| POST | `/api/skills/:name/update` | 一键更新 |
| GET | `/api/skills/updates/check` | 检查更新 |
| GET | `/api/skills/:name/files` | Skill 文件列表 |
| GET | `/api/skills/:name/file?path=` | 读取单个文件（防路径越界） |
| GET | `/api/mcp/status` / `/tools` | MCP 状态 / 工具 |
| POST | `/api/mcp/reload` | 热重载 MCP |
| GET/POST | `/api/games` | 游戏列表 / 创建 |
| POST | `/api/games/:id/call` | 调用 MCP 工具 |
| POST | `/api/games/:id/validate` | 校验 |
| POST | `/api/games/:id/publish` | 发布 |
| POST | `/api/builds/dispatch` | 触发镜像构建 |
| POST | `/api/builds/sync` | 同步构建状态 |
| GET/PUT | `/api/settings` | 平台设置 |

## 自动构建与镜像

`.github/workflows/docker.yml` 在 `main` 分支 push、`v*` tag 或手动触发时，构建并推送：

- `ghcr.io/<owner>/<repo>-backend:<tag>`
- `ghcr.io/<owner>/<repo>-frontend:<tag>`

后台「自动构建」页面通过 GitHub API 触发 `workflow_dispatch` 并同步运行结果。对于 `baotuo88/baotuo-games`，GitHub Actions 会发布 `ghcr.io/baotuo88/baotuo-games-backend:latest` 和 `ghcr.io/baotuo88/baotuo-games-frontend:latest`。首次推送后，在 GitHub Actions 构建成功前暂不可拉取。部署时设置 `IMAGE_PREFIX=ghcr.io/baotuo88/baotuo-games`、`TAG=latest`，并使用 Compose 镜像配置（`docker-compose.yml` 支持 `DEPLOY_FROM_IMAGE=true`），不再本地构建。若 GHCR 镜像为私有，部署主机需先登录 GHCR。

## 安全说明

- 生产环境必须设置强随机 `ADMIN_TOKEN`（当前启动会检查）；只有 `/api/health` 不要求令牌，其他 API 默认拒绝未授权请求。
- 默认不信任任何代理转发头。仅当 API 确认只能经由可信反向代理访问时，按代理拓扑配置 `TRUST_PROXY_HOPS`；不要直接信任用户可伪造的 `X-Forwarded-For`。
- API Key 仅存储于服务端 `data/`，请勿提交到 Git（已在 `.gitignore` 中排除）。
- Skill 安装与 ZIP 上传均做路径越界校验，更新时保留临时备份并自动清理。
- 建议为 GHCR 使用最小权限 Token，并通过反向代理启用 HTTPS。

## 后续可扩展方向

- 多租户与用户账号体系
- 游戏模板市场与在线 Remix
- MCP 远程（HTTP/SSE）接入
- 构建产物自动部署到目标服务器
- 任务队列（BullMQ）承载长时间游戏生成

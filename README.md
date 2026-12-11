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
docker compose up -d --build
```

默认访问地址为 http://localhost:3034 。如需使用其他对外端口，可设置 `WEB_PORT`。

### 接入 OpenGame MCP（可选但推荐）

1. 将 OpenGame 仓库克隆到宿主机，例如 `/opt/opengame`。
2. 在 `.env` 中配置：

```env
MCP_ENABLED=true
MCP_COMMAND=node
MCP_ARGS=--experimental-strip-types,/app/opengame/mcp.ts
OPENGAME_PATH=/opt/opengame
OPENGAME_DATA_PATH=/opt/opengame-data
```

3. 重启后进入「Skills」页面点击「查看工具」，可看到 `openmotion_game_*` 工具列表。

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
| `MCP_COMMAND` / `MCP_ARGS` | MCP 启动命令与参数 | `node` / 空 |
| `MOTION_DATA_DIR` | OpenGame 数据目录 | 空 |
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

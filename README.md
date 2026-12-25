# ChopChop

跨端个人待办与持续提醒助手（Desktop · Web · iOS · Android）。

## 核心特性

- **自然语言快记**：支持实时解析时间、提前提醒、优先级与重复规则（本地规则解析 + 可选云端 AI 增强）。
- **多端统一持续提醒**：任务到期后按设定间隔持续提醒，在任意一端完成 / 延后 / 确认后全端同步静默；断网或本地试用模式下由本机兜底持续提醒。
- **灵活视图与重复引擎**：列表 / 看板双视图、自定义视图与字段、完整重复任务调度（含工作日、法定节假日、农历、艾宾浩斯记忆法与逾期折叠）。
- **零门槛本地试用与离线队列**：无需注册即可本地试用并随时无损迁移至云端；断网可照常读写，联网后自动回放队列并支持冲突可视化处理。
- **商店合规与数据自主**：内置 JSON 全量导出与恢复（恢复前自动安全备份）、脱敏诊断日志导出，以及应用内永久注销账号清空云端数据。

## 目录结构

- `packages/shared`：共享类型、自然语言与重复任务调度引擎
- `packages/server`：Fastify + PostgreSQL + Redis + WebSocket 实时同步与持续提醒调度服务端（同时托管 `/` 官网宣传页与 `/app` 网页版应用）
- `packages/desktop`：Electron 桌面端（Windows / macOS）与 Web SPA（构建挂载于 `/app/`）
- `packages/website`：对外官网介绍与下载宣传页（构建挂载于 `/`）
- `mobile`：Expo React Native 移动端（iOS / Android）
- `deploy`：Docker Compose 与 Nginx 反向代理配置
- `docs`：商店上架清单（[store-release-checklist.md](docs/store-release-checklist.md)）与重复任务场景说明

## 本地开发

需要 Node.js `>= 20`：

```bash
npm install
cp .env.example .env   # 按需填写数据库连接与 OIDC 参数（chmod 600）

npm run build -w @chopchop/shared
npm run dev:server
npm run dev:desktop
npm run dev:website
```

## 质量校验与测试

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run build:web -w @chopchop/desktop
npm run build:website
```

## 环境变量说明

完整变量模板见 [.env.example](.env.example)，核心项包括：

- `APP_ORIGIN` / `CORS_ORIGINS`：对外站点域名与允许的跨域来源白名单
- `DATABASE_URL` / `REDIS_URL` / `REDIS_PREFIX`：PostgreSQL 与 Redis 连接配置
- `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI`：OIDC 身份认证配置
- `SESSION_SECRET`：Web 会话 Cookie 签名密钥
- `SUPPORT_EMAIL`：隐私政策（`/legal/privacy`）与服务条款（`/legal/terms`）展示的支持邮箱
- `RATE_LIMIT_PER_MINUTE` / `AI_PARSE_PER_MINUTE` / `AI_PARSE_PER_DAY`：全站限流与单用户 AI 解析配额

## Docker 部署与商店打包

```bash
# 服务端构建与启动（需先存在外部网络 services-net 与 .env）
docker compose -f deploy/docker-compose.yml up -d --build

# 桌面端直装包（含自动更新元数据）
npm run package:win -w @chopchop/desktop
npm run package:mac -w @chopchop/desktop

# 桌面端商店包（Microsoft Store APPX / Mac App Store MAS，自动禁用自更新）
npm run package:win:store -w @chopchop/desktop
npm run package:mac:store -w @chopchop/desktop
```

商店密钥配置与提审要点请参考 [docs/store-release-checklist.md](docs/store-release-checklist.md)。

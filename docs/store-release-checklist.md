# ChopChop Desktop 商店上架与签名发布清单

本文档记录 **Microsoft Store（APPX / MSIX）**、**Mac App Store（MAS）** 以及 **官网直装（NSIS / DMG）** 三种分发渠道所需的密钥配置与提审要点。

## 1. 统一的包标识
- 桌面端 & 移动端统一 Bundle / App ID：`top.cone387.chopchop`
- 隐私政策地址：`https://chop.cone387.top/legal/privacy`（可在服务端通过 `SUPPORT_EMAIL` 配置联系邮箱）
- 服务条款地址：`https://chop.cone387.top/legal/terms`
- 商店版构建自动将 `CHOPCHOP_DISTRIBUTION=store` 注入主进程，**自动禁用 `electron-updater` 自更新**（满足两大商店审核要求）。

## 2. Microsoft Store（Windows Partner Center）
在 Partner Center 创建应用（预留名称 `ChopChop`）后，在「产品管理 → 产品标识」中获取以下值并填入 GitHub Actions Secrets：

| Secret 名称 | 说明 |
| --- | --- |
| `MS_STORE_IDENTITY_NAME` | Partner Center 的 Package/Identity/Name（例如 `12345YourName.ChopChop`） |
| `MS_STORE_PUBLISHER` | Partner Center 的 Package/Identity/Publisher（格式 `CN=xxxxxxxx-xxxx-...`） |
| `MS_STORE_PUBLISHER_DISPLAY_NAME` | 开发者显示名称 |

本地或 CI 打包命令：
```bash
npm run package:win:store -w @chopchop/desktop
```
产物位于 `packages/desktop/dist-store/*.appx`，直接上传至 Partner Center 即可（微软商店会自动签名，无需自购 EV 证书）。

## 3. Mac App Store（App Store Connect）
在 Apple Developer Portal 为 `top.cone387.chopchop` 创建：
1. **3rd Party Mac Developer Application** 证书（导出 `.p12` 并 Base64 编码）
2. **3rd Party Mac Developer Installer** 证书（导出 `.p12` 并 Base64 编码）
3. **Mac App Store Provisioning Profile**（下载 `.provisionprofile` 并 Base64 编码）

填入 GitHub Actions Secrets：

| Secret 名称 | 说明 |
| --- | --- |
| `MAS_CSC_LINK` | 3rd Party Mac Developer Application `.p12` 的 Base64 |
| `MAS_CSC_KEY_PASSWORD` | 上述 `.p12` 密码 |
| `MAS_INSTALLER_CSC_LINK` | 3rd Party Mac Developer Installer `.p12` 的 Base64 |
| `MAS_INSTALLER_CSC_KEY_PASSWORD` | 上述 `.p12` 密码 |
| `MAS_PROVISIONING_PROFILE_BASE64` | `.provisionprofile` 文件的 Base64 |

本地或 CI 打包命令：
```bash
npm run package:mac:store -w @chopchop/desktop
```
产物为 `packages/desktop/dist-store/*.pkg`，使用 Apple **Transporter** 上传至 App Store Connect。

> **Apple 审核提示**：
> - 桌面端已内置「先本地试用（免登录）」模式与「设置 → 账号与同步 → 永久注销账号并清空数据」，可满足 Guideline 5.1.1(v)。
> - 若登录页（Authentik）配置了 Google / GitHub 等第三方社交登录，请同时在 Authentik 中启用 **Sign in with Apple**，以满足 Guideline 4.8。

## 4. 官网直装版（GitHub Releases + `electron-updater`）
打 Tag `desktop-v0.2.0` 推送后，`.github/workflows/desktop-release.yml` 会自动构建并发布 GitHub Release（含 `latest.yml` 与 `latest-mac.yml`）。可选配签名/公证 Secrets：
- Windows：`WIN_CSC_LINK`、`WIN_CSC_KEY_PASSWORD`
- macOS（Developer ID Application + 公证）：`MAC_CSC_LINK`、`MAC_CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`

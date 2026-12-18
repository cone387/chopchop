# ChopChop Mobile (Expo SDK 54)

ChopChop iOS / Android 移动端客户端，直接复用 `../packages/shared/src` 类型与排期逻辑，对接 ChopChop Fastify 后端（OIDC 登录、WebSocket 实时同步、Expo Push 持续提醒）。

## 标识与配置

- **Bundle ID / Package**: `top.cone387.chopchop`
- **Deep Link Scheme**: `chopchop://auth/callback`
- **默认服务器**: `https://chop.cone387.top`
- **iOS 特殊权限**: 已声明 `com.apple.developer.usernotifications.time-sensitive` 与 `remote-notification` 后台模式。

## 本地开发

```bash
cd mobile
npm install
npm run typecheck
npm test
npm start
```

## iOS 真机打包（EAS Build / TestFlight）

首次打包前关联 EAS 项目并配置 Apple Developer 签名与 APNs Push Key：

```bash
cd mobile
npx eas login
npx eas init
# 构建 iOS 真机开发包（支持远程 Push 通知调试）
npx eas build --profile development --platform ios
# 构建生产包并提交 TestFlight / App Store
npx eas build --profile production --platform ios
npx eas submit --profile production --platform ios
```

> 服务端推送需配置 `EXPO_PUSH_ACCESS_TOKEN`（可选，开启 Enhanced Security 时必填），并确保 Apple Developer 后台为 `top.cone387.chopchop` 勾选 **Push Notifications** 与 **Time Sensitive Notifications** 能力。

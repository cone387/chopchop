# ChopChop 产品宣传视频（Remotion）

使用 [Remotion](https://www.remotion.dev/) 编写的 30 秒产品宣传片，支持 **16:9 横屏（1920×1080）** 与 **9:16 竖屏（1080×1920）** 双画幅自适应排版，全部内容为可编辑 React 代码。

## 产物清单

- `../videos/chopchop-promo-16x9.mp4`：16:9 横屏版（含 CC BY 3.0 背景音乐）
- `../videos/chopchop-promo-16x9-nomusic.mp4`：16:9 横屏无配乐版
- `../videos/chopchop-promo-9x16.mp4`：9:16 竖屏版（含背景音乐，适配小红书 / 抖音 / 视频号）
- `../videos/chopchop-promo-9x16-nomusic.mp4`：9:16 竖屏无配乐版
- `../packages/website/public/media/promo-16x9.mp4`：官网 Web 播放优化版（H.264 `faststart`）
- `../packages/website/public/media/promo-poster.jpg`：官网视频封面帧

## 分镜（30s · 900 帧 @ 30fps）

| # | 场景 | 时间 | 内容 |
| --- | --- | --- | --- |
| 1 | 痛点开场 & 品牌亮相 | 0.0 – 3.8s | 普通通知划掉即忘 → `//` 动效转场 → ChopChop 亮相 |
| 2 | 一句话自然语言快记 | 3.3 – 10.8s | 实时打字 + 双例拆解（高优提醒 + 法定工作日） |
| 3 | 多端持续提醒一端静默 | 10.3 – 18.5s | 桌面 / 手机 / 网页脉冲提醒 → 一端点击完成 → 全端同步静默 |
| 4 | 重复引擎与离线安全 | 18.0 – 24.8s | 法定调休、农历循环、艾宾浩斯、离线队列与数据自主 |
| 5 | 全端生态 & CTA | 24.3 – 30.0s | 5 端状态 + `gochopchop.com` 免登录试用号召 |

## 常用命令

```bash
npm install
npm run typecheck
npm run dev           # 启动 Remotion Studio 逐帧预览
npm run render:16x9   # 渲染 16:9 横屏版
npm run render:9x16   # 渲染 9:16 竖屏版
npm run still:poster  # 渲染官网封面图
```

背景音乐采用 CC BY 3.0 协议（`Straight To The Light` by AlexBeroza），署名见 [public/music/ATTRIBUTION.txt](public/music/ATTRIBUTION.txt)。对外发布带配乐版本时请保留署名信息。

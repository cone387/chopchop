function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const LEGAL_STYLE = `
  :root { color-scheme: light dark; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    line-height: 1.7;
    background: #f8f9fb;
    color: #18181b;
    padding: 40px 20px 64px;
  }
  @media (prefers-color-scheme: dark) {
    body { background: #111318; color: #eceef2; }
    article { background: #1b1f27; border-color: #2b313d; }
    h2 { border-color: #2b313d; }
    .meta { color: #9ca3af; }
    a { color: #f87171; }
  }
  article {
    max-width: 760px;
    margin: 0 auto;
    background: #ffffff;
    border: 1px solid #e5e7eb;
    border-radius: 16px;
    padding: 32px 36px;
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.06);
  }
  h1 { margin: 0 0 8px; font-size: 26px; }
  .meta { margin: 0 0 24px; font-size: 13px; color: #6b7280; }
  h2 { margin: 28px 0 10px; font-size: 17px; padding-top: 16px; border-top: 1px solid #f0f1f4; }
  p, li { font-size: 14.5px; }
  ul { padding-left: 20px; }
  a { color: #d6282f; text-decoration: none; }
  a:hover { text-decoration: underline; }
  .back-link { display: inline-block; margin-bottom: 18px; font-size: 13.5px; font-weight: 600; }
`

function wrapLegalPage(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} · ChopChop</title>
  <style>${LEGAL_STYLE}</style>
</head>
<body>
  <article>
    <a class="back-link" href="/about">← 返回 ChopChop 官网</a>
    ${bodyHtml}
  </article>
</body>
</html>`
}

export function renderPrivacyPolicyHtml(supportEmail: string): string {
  const email = escapeHtml(supportEmail)
  return wrapLegalPage(
    '隐私政策',
    `<h1>ChopChop 隐私政策</h1>
    <p class="meta">生效日期：2026 年 12 月 21 日 · 适用端：ChopChop Desktop（Windows / macOS）、Web、iOS、Android</p>
    <p>ChopChop 重视你的个人隐私与数据控制权。本政策说明我们在提供待办管理与跨端持续提醒服务时，如何收集、使用、存储及删除你的信息。</p>

    <h2>1. 我们收集的信息</h2>
    <ul>
      <li><strong>账号基础信息</strong>：登录时从身份认证服务获取的唯一用户标识（User ID）、昵称与电子邮箱，仅用于识别账号与隔离不同用户的数据。</li>
      <li><strong>任务与提醒内容</strong>：你主动创建的任务标题、备注、清单、分组、子项、自定义视图/字段、提醒时间及界面偏好设置，用于云端保存与多端同步。</li>
      <li><strong>设备与推送标识</strong>：桌面端设备登录凭证哈希及移动端系统推送令牌（APNs / FCM / Expo Push Token），仅用于维持登录状态及送达任务持续提醒。</li>
      <li><strong>本地试用数据</strong>：如果你选择「本地试用模式」，数据仅保存在你的本机设备存储中，不会上传到 ChopChop 服务器。</li>
    </ul>

    <h2>2. 我们如何使用与保护数据</h2>
    <ul>
      <li>我们<strong>不进行任何跨应用追踪</strong>，不接入第三方广告 SDK，也不会出售或出租你的个人数据。</li>
      <li>网络传输全程采用 HTTPS / WSS 加密；桌面端本地令牌使用操作系统钥匙串（Windows DPAPI / macOS Keychain）加密保存。</li>
      <li>当你启用自然语言智能解析时，仅将你输入的单条待办文本及当前清单名称（不含账号密码或其他任务）发送至 ChopChop 服务端配置的 AI 模型接口（官方服务使用 NewAPI 托管的 <code>xing</code> 模型，自建服务端以管理员配置为准），仅用于提取任务标题、时间、优先级与重复规则，不用于跨应用追踪或广告投放；你可随时选择「按原文创建」或离线/本地模式仅使用本机规则解析。</li>
    </ul>

    <h2>3. 你的数据权利（导出与永久删除）</h2>
    <ul>
      <li><strong>随时导出</strong>：你可以在「设置 → 数据与备份」随时将全部任务、清单与配置导出为标准 JSON 文件。</li>
      <li><strong>应用内永久注销</strong>：你可以在「设置 → 账号与同步 → 永久注销账号并清空数据」一键永久删除你在 ChopChop 服务器上的全部任务、提醒、推送设备及登录凭证，删除后不可恢复。</li>
    </ul>

    <h2>4. 联系我们</h2>
    <p>如对本隐私政策有任何疑问或数据相关诉求，请联系：<a href="mailto:${email}">${email}</a>。</p>`
  )
}

export function renderTermsOfServiceHtml(supportEmail: string): string {
  const email = escapeHtml(supportEmail)
  return wrapLegalPage(
    '服务条款',
    `<h1>ChopChop 服务条款</h1>
    <p class="meta">生效日期：2026 年 12 月 21 日</p>
    <p>感谢使用 ChopChop。下载、安装或使用 ChopChop 桌面端、网页端及移动端应用，即表示你同意以下条款。</p>

    <h2>1. 服务内容</h2>
    <p>ChopChop 提供个人待办事项管理、重复任务调度、跨端数据同步及持续提醒功能。你可以选择无需账号的「本地试用模式」，也可以登录官方服务或自建服务器开启云端同步。</p>

    <h2>2. 账号与使用规范</h2>
    <ul>
      <li>请妥善保管你的登录凭证；你应对自己账号下的所有数据与操作负责。</li>
      <li>请勿滥用接口、实施自动化高频刷取或干扰服务正常运行。为保障所有用户的服务稳定性，服务端会对接口请求与智能解析次数实施合理限流。</li>
    </ul>

    <h2>3. 数据归属与备份</h2>
    <p>你在 ChopChop 中创建的全部任务与清单内容归你本人所有。尽管我们会采取合理的工程措施保障云端数据安全，仍建议重要数据定期使用内置的 JSON 备份导出功能留存副本。</p>

    <h2>4. 提醒与免责声明</h2>
    <p>持续提醒功能受设备电量、系统省电策略、操作系统通知权限及网络连通性影响。ChopChop 致力于提供可靠提醒，但不对因系统拦截、设备关机或不可抗力导致的提醒延迟承担超出法律规定的责任；请勿将其用于生命安全或高危工业场景的唯一告警手段。</p>

    <h2>5. 终止与联系</h2>
    <p>你可以随时在应用内导出数据并注销账号。如有问题或反馈，请联系：<a href="mailto:${email}">${email}</a>。</p>`
  )
}

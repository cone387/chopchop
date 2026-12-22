# ChopChop Workspace Rules

## Frontend UI & Typography
- **Do NOT modify `--font-sans` in `packages/desktop/src/renderer/src/styles/tokens.css`.**
  - Keep it strictly as `-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`.
  - Never add explicit Chinese font fallbacks (`'PingFang SC'`, `'Hiragino Sans GB'`, `'Microsoft YaHei UI'`, `'Microsoft YaHei'`, etc.) during UI audits or typography optimizations — this alters font rendering in an undesirable way for the user and has been explicitly rejected.

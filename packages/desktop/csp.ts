import type { Plugin } from 'vite'

/**
 * Content-Security-Policy for the renderer (desktop + hosted web build).
 *
 * - Scripts only from the app bundle: no inline scripts, no eval, no remote code.
 * - `connect-src` allows any https/wss (and http/ws for self-hosted / LAN servers) because the API server is
 *   user-configurable; it's the only remote capability the renderer has.
 * - Inline styles are needed for React `style` props.
 *
 * Only applied to production builds: the Vite dev server injects inline scripts for HMR / React Refresh.
 */
export const RENDERER_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self' https: wss: http: ws:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-src 'none'",
  "worker-src 'self' blob:"
].join('; ')

export function cspPlugin(): Plugin {
  return {
    name: 'chopchop-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${RENDERER_CSP}" />`
      )
    }
  }
}

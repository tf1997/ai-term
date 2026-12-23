import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// Bundled Noto Sans SC Variable ships with asymmetric vertical metrics
// (ascent ~116%, descent ~28.8%), which drops CJK glyphs ~1–1.5px below
// adjacent icons and Latin/monospace text on Windows/Linux compared to
// macOS PingFang SC (106% / 34%). Normalize to balanced CJK metrics so
// Segoe UI / Ubuntu + Noto Sans SC align cleanly across all font sizes.
const NOTO_SANS_SC_METRIC_OVERRIDES =
  '  ascent-override: 108%;\n  descent-override: 32%;\n  line-gap-override: 0%;\n'

function normalizeNotoSansScMetrics(): Plugin {
  return {
    name: 'normalize-noto-sans-sc-metrics',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.replace(/\\/g, '/').split('?')[0]
      if (
        !normalizedId.includes('@fontsource-variable/noto-sans-sc/') ||
        !normalizedId.endsWith('.css') ||
        !code.includes('Noto Sans SC Variable')
      ) {
        return null
      }
      const next = code.replace(
        /(font-family:\s*['"]?Noto Sans SC Variable['"]?;\s*\r?\n)/g,
        `$1${NOTO_SANS_SC_METRIC_OVERRIDES}`
      )
      return next === code ? null : { code: next, map: null }
    }
  }
}

export default defineConfig({
  plugins: [normalizeNotoSansScMetrics(), vue()],
  clearScreen: false,
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true
  }
})

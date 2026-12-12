import { createApp } from 'vue'
import App from './app/App.vue'
import './app/styles/index.css'
import { desktopPlatform } from './shared/platform/platform'
import { showDesktopWindow } from './shared/platform/windowChrome'

async function bootstrap() {
  const platform = desktopPlatform()
  document.documentElement.dataset.platform = platform
  if (import.meta.env.DEV) {
    const { installDevBridgeIfConfigured } = await import('./shared/platform/devBridge')
    await installDevBridgeIfConfigured()
  }
  await Promise.all([
    import('@fontsource/jetbrains-mono/400.css'),
    import('@fontsource/jetbrains-mono/500.css'),
    import('@fontsource/jetbrains-mono/600.css'),
    import('@fontsource/jetbrains-mono/700.css'),
    import('@fontsource/fira-code/400.css'),
    import('@fontsource/fira-code/600.css'),
    import('@fontsource/fira-code/700.css'),
    ...(platform === 'windows' || platform === 'linux' ? [import('@fontsource-variable/noto-sans-sc')] : [])
  ])

  createApp(App).mount('#app')
  requestAnimationFrame(() => {
    void showDesktopWindow()
  })
}

void bootstrap()

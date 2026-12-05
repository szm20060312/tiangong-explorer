import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  timeout: process.env.TEST_SITE_URL ? 180000 : 90000,
  expect: { timeout: process.env.TEST_SITE_URL ? 120000 : 30000 },
  use: {
    // Snapshot/assembly regressions exercise immediate transitions. The
    // playback suite overrides this to test the normal animated path.
    reducedMotion: 'reduce',
    baseURL: process.env.TEST_SITE_URL || 'http://127.0.0.1:5185/',
    viewport: { width: 1080, height: 775 },
    launchOptions: {
      executablePath: process.env.CHROME_PATH || undefined,
      args: process.platform === 'win32' ? ['--use-angle=d3d11'] :
        ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: process.env.TEST_SITE_URL ? undefined : {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 5185 --strictPort',
    url: 'http://127.0.0.1:5185',
    reuseExistingServer: false,
  },
})

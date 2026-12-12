import { defineConfig } from '@playwright/test'

// CI rasterizes the full GLB in software, including screenshots and any
// frames awaited by Playwright's actionability checks.
const softwareCI = (!!process.env.CI && process.platform !== 'win32') || process.env.SOFTWARE_RENDERER==='1'

export default defineConfig({
  testDir: 'tests/browser',
  timeout: softwareCI ? 300000 : process.env.TEST_SITE_URL ? 180000 : 90000,
  expect: { timeout: softwareCI || process.env.TEST_SITE_URL ? 120000 : 30000 },
  reporter: softwareCI ? 'list' : undefined,
  use: {
    // Snapshot/assembly regressions exercise immediate transitions. The
    // playback suite overrides this to test the normal animated path.
    reducedMotion: 'reduce',
    baseURL: process.env.TEST_SITE_URL || 'http://127.0.0.1:5185/',
    viewport: { width: 1080, height: 775 },
    launchOptions: {
      executablePath: process.env.CHROME_PATH || undefined,
      args: process.platform === 'win32' && !softwareCI ? ['--use-angle=d3d11'] :
        ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: process.env.TEST_SITE_URL ? undefined : {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 5185 --strictPort',
    url: 'http://127.0.0.1:5185',
    reuseExistingServer: false,
  },
})

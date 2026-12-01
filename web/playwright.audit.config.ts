import { defineConfig } from '@playwright/test'
import desktop from './playwright.config'

export default defineConfig({
  ...desktop,
  testDir: 'tests/audit',
  workers: 2,
  outputDir: 'test-results/audit',
  use: { ...desktop.use, screenshot: 'only-on-failure' },
})

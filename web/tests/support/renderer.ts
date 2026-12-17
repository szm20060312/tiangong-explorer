// Use the same flag for Chromium launch options and animation time budgets.
export const softwareCI = (!!process.env.CI && process.platform !== 'win32') || process.env.SOFTWARE_RENDERER === '1'

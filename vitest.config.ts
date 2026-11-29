import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: { include: ['tests/**/*.spec.ts'], alias: { electron: new URL('./tests/electron-stub.ts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') } }
})

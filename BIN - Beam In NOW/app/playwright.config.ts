import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5173',
    // The installed Chrome, so no browser download is needed.
    channel: 'chrome',
    headless: true,
    launchOptions: {
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    },
    permissions: ['camera', 'microphone', 'geolocation'],
    geolocation: { latitude: 38.7223, longitude: -9.1393, accuracy: 12 },
  },
  webServer: [
    { command: 'node tools/dev-relay.mjs', port: 7777, reuseExistingServer: true },
    { command: 'npx vite --port 5173 --strictPort', port: 5173, reuseExistingServer: true },
  ],
});

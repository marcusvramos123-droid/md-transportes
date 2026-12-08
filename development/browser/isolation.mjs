import { chromium } from 'playwright';

export const launchBrowser = () => chromium.launch({
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  proxy: { server: 'http://127.0.0.1:1', bypass: '127.0.0.1' }
});

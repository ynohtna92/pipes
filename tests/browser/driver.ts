import { mkdir } from 'node:fs/promises';

export { chromium } from 'playwright';

await mkdir(new URL('../../.qa/', import.meta.url), { recursive: true });
declare global {
  interface Window {
    copied: string;
  }
}

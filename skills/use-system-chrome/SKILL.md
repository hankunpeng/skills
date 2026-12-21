---
name: use-system-chrome
description: Configure and enforce browser automation tools (Playwright, Puppeteer / puppeteer-core, Selenium, @playwright/mcp, browser-use, agent-browser, and headless Chrome / CDP scripts) to reuse the system's installed Google Chrome browser instead of downloading bundled Chromium, Chrome for Testing, WebKit, or Firefox binaries (~500 MB - 2 GB each). Use whenever installing or configuring browser automation packages, writing E2E tests, web scraping, screenshot/PDF generation, MCP browser setup, or troubleshooting missing browser errors (such as "Executable doesn't exist", "Could not find Chrome", playwright install, or puppeteer browsers install).
---

# Use System Chrome

This skill enforces reusing the locally installed **Google Chrome** browser across **Playwright**, **Puppeteer (`puppeteer-core`)**, **Selenium**, and AI browser tools / MCP servers, eliminating redundant bundled browser downloads (~500 MB to 2 GB each) and keeping disk footprint minimal.

---

## Agent Instructions & Strict Rules

When this skill is active, AI Agents must strictly adhere to the following rules:

1. **NEVER download bundled browser binaries**:
   - Do NOT execute `npx playwright install`, `playwright install`, `npx playwright install-deps`, `npx puppeteer browsers install`, or `agent-browser install` unless the user explicitly demands Firefox/WebKit or an isolated Chrome for Testing build.
2. **Prefer `puppeteer-core` and set skip-download env vars on install**:
   - For new Puppeteer code, prefer `puppeteer-core` over `puppeteer` (it never triggers browser downloads).
   - When installing packages or dependencies that may pull browser automation libraries, prepend the skip-download environment variables:
     ```bash
     PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
     PUPPETEER_SKIP_DOWNLOAD=true \
     PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
     npm install
     # or pnpm install / yarn install / bun install
     ```
3. **ALWAYS target system Chrome in config and code**:
   - **Playwright**: configure `channel: 'chrome'` (CLI: `--channel=chrome`, Python: `channel="chrome"`).
   - **Puppeteer / `puppeteer-core`**: pass `channel: 'chrome'` or `executablePath` (with `PUPPETEER_EXECUTABLE_PATH` / `CHROME_BIN` fallback), and add `puppeteer.config.cjs` with `skipDownload: true` when using `puppeteer`.
   - **Selenium (4.6+ / Selenium Manager)**: set `SE_AVOID_BROWSER_DOWNLOAD=true` and specify the Chrome binary path explicitly (`options.binary_location` in Python, `options.setBinary(...)` in Java, `options.setChromeBinaryPath(...)` in Node.js).
   - **AI browser CLIs & MCPs**:
     - `@playwright/mcp`: pass `--browser=chrome` or `--executable-path` (or set `PLAYWRIGHT_MCP_EXECUTABLE_PATH`).
     - `browser-use`: use `BrowserProfile(executable_path=...)` or `Browser.from_system_chrome()`.
     - `agent-browser`: set `AGENT_BROWSER_EXECUTABLE_PATH` or configure `executablePath` in `~/.agent-browser/config.json`.
4. **Handle Missing Browser Errors Correctly**:
   - If a tool throws `Executable doesn't exist at ...`, `Could not find Chrome ...`, or a similar error, do NOT reflexively run browser download commands (`playwright install`, `puppeteer browsers install`, `agent-browser install`).
   - Instead, run `bash scripts/verify-chrome.sh` to verify local Google Chrome is installed and check that `channel`, `executablePath`, and skip-download environment variables are configured correctly.

---

## Configuration & Code Templates

### 1. Playwright

#### Playwright Test Configuration (`playwright.config.ts` / `playwright.config.js`)

```typescript
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'Google Chrome',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chrome', // Uses system-installed Google Chrome
      },
    },
  ],
});
```

Run tests using the project or CLI flag:

```bash
npx playwright test --project="Google Chrome"
# or run directly with the channel flag
npx playwright test --channel=chrome
```

#### Node.js / TypeScript Script

```typescript
import { chromium } from 'playwright';

async function run() {
  const browser = await chromium.launch({
    channel: 'chrome', // Reuses local Google Chrome
    headless: true,    // Set to false for headed debugging
  });

  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto('https://example.com');
  console.log('Title:', await page.title());

  await browser.close();
}

run();
```

#### Python Script (Sync API)

```python
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page()
    page.goto("https://example.com")
    print("Title:", page.title())
    browser.close()
```

#### Python Script (Async API)

```python
import asyncio
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", headless=True)
        page = await browser.new_page()
        await page.goto("https://example.com")
        print("Title:", await page.title())
        await browser.close()

asyncio.run(main())
```

---

### 2. Puppeteer & `puppeteer-core`

Prefer installing `puppeteer-core` for new projects so no browser binary is ever fetched:

```bash
npm install puppeteer-core
```

If a project already depends on `puppeteer`, place a `puppeteer.config.cjs` at the project root to skip browser downloads:

```javascript
// puppeteer.config.cjs
/** @type {import('puppeteer').Configuration} */
module.exports = {
  skipDownload: true,
};
```

#### Node.js / TypeScript Script

```typescript
import puppeteer from 'puppeteer-core'; // or 'puppeteer'

async function run() {
  const executablePath =
    process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_BIN;

  const browser = await puppeteer.launch({
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    headless: true,
  });

  const page = await browser.newPage();
  await page.goto('https://example.com');
  console.log('Title:', await page.title());

  await browser.close();
}

run();
```

---

### 3. Selenium

Prevent Selenium Manager (Selenium 4.6+) from downloading Chrome for Testing by setting:

```bash
export SE_AVOID_BROWSER_DOWNLOAD=true
```

#### Python

```python
import os
import platform
from selenium import webdriver
from selenium.webdriver.chrome.options import Options

def resolve_chrome_path() -> str:
    env_path = os.environ.get("CHROME_BIN") or os.environ.get("PUPPETEER_EXECUTABLE_PATH")
    if env_path:
        return env_path
    system = platform.system()
    if system == "Darwin":
        return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    if system == "Windows":
        return r"C:\Program Files\Google\Chrome\Application\chrome.exe"
    return "/usr/bin/google-chrome"

options = Options()
options.binary_location = resolve_chrome_path()
options.add_argument("--headless=new")

driver = webdriver.Chrome(options=options)
driver.get("https://example.com")
print("Title:", driver.title)
driver.quit()
```

#### Node.js (`selenium-webdriver`)

```typescript
import { Builder } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome';

const options = new chrome.Options();
options.setChromeBinaryPath(
  process.env.CHROME_BIN ||
    process.env.PUPPETEER_EXECUTABLE_PATH ||
    (process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : '/usr/bin/google-chrome')
);
options.addArguments('--headless=new');

const driver = await new Builder()
  .forBrowser('chrome')
  .setChromeOptions(options)
  .build();

await driver.get('https://example.com');
console.log('Title:', await driver.getTitle());
await driver.quit();
```

---

### 4. AI Browser Tools & MCPs

#### `@playwright/mcp`

Use `--browser=chrome`, and optionally pin `--executable-path` or `PLAYWRIGHT_MCP_EXECUTABLE_PATH`:

```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["@playwright/mcp@latest", "--browser=chrome"],
      "env": {
        "PLAYWRIGHT_MCP_EXECUTABLE_PATH": "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      }
    }
  }
}
```

#### `browser-use` (Python)

```python
from browser_use import Browser, BrowserProfile, BrowserSession

# Option A: automatic system Chrome detection
browser_session = Browser.from_system_chrome(headless=False)

# Option B: explicit executable path
browser_profile = BrowserProfile(
    executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless=False,
)
browser_session = BrowserSession(browser_profile=browser_profile)
```

#### `agent-browser`

Set the environment variable before invoking `agent-browser`:

```bash
export AGENT_BROWSER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
agent-browser open https://example.com
```

Or persist it in `~/.agent-browser/config.json`:

```json
{
  "executablePath": "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
}
```

---

## System Chrome Paths (Fallback Reference)

If `channel: 'chrome'` cannot automatically detect Google Chrome (e.g., non-standard directories or customized containers), specify `executablePath` explicitly:

* **macOS**:
  `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`
* **Linux**:
  `/usr/bin/google-chrome` or `/usr/bin/google-chrome-stable`
* **Windows**:
  `C:\Program Files\Google\Chrome\Application\chrome.exe` or `C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`

Cross-platform Node.js helper:

```typescript
export function resolveChromePath(): string {
  const fromEnv =
    process.env.CHROME_BIN || process.env.PUPPETEER_EXECUTABLE_PATH;
  if (fromEnv) return fromEnv;

  switch (process.platform) {
    case 'darwin':
      return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    case 'win32':
      return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    default:
      return '/usr/bin/google-chrome';
  }
}
```

---

## Environment Setup & Verification Scripts

Preview the environment variable changes without modifying your shell profile:

```bash
bash scripts/setup-env.sh --dry-run
```

Idempotently append skip-download and system Chrome environment variables (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD`, `PUPPETEER_SKIP_DOWNLOAD`, `PUPPETEER_SKIP_CHROMIUM_DOWNLOAD`, `SE_AVOID_BROWSER_DOWNLOAD`, `CHROME_BIN`, `PUPPETEER_EXECUTABLE_PATH`, `AGENT_BROWSER_EXECUTABLE_PATH`) to your shell profile:

```bash
bash scripts/setup-env.sh
```

Verify local Google Chrome, check environment variables, and test launching Chrome with any installed Playwright / Puppeteer libraries:

```bash
bash scripts/verify-chrome.sh
```

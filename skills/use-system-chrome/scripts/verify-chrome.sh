#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${BLUE}=== System Google Chrome Verification ===${NC}"

# 1. Check system Chrome version and path
OS_TYPE="$(uname -s)"
CHROME_VERSION=""
CHROME_PATH=""

if [ "$OS_TYPE" = "Darwin" ]; then
    CHROME_APP="/Applications/Google Chrome.app"
    PLIST="${CHROME_APP}/Contents/Info.plist"
    CHROME_BIN_CANDIDATE="${CHROME_APP}/Contents/MacOS/Google Chrome"
    if [ -x "$CHROME_BIN_CANDIDATE" ] && [ -f "$PLIST" ]; then
        CHROME_VERSION="$(defaults read "$PLIST" CFBundleShortVersionString 2>/dev/null || true)"
        CHROME_PATH="$CHROME_BIN_CANDIDATE"
        echo -e "${GREEN}✓ Local Google Chrome found!${NC}"
        echo -e "  Version: ${CHROME_VERSION}"
        echo -e "  Binary:  ${CHROME_PATH}"
    else
        echo -e "${RED}✗ Google Chrome not found at ${CHROME_APP}${NC}"
        exit 1
    fi
elif [ "$OS_TYPE" = "Linux" ]; then
    CHROME_BIN_CANDIDATE="$(command -v google-chrome || command -v google-chrome-stable || true)"
    if [ -n "$CHROME_BIN_CANDIDATE" ]; then
        CHROME_VERSION="$("$CHROME_BIN_CANDIDATE" --version 2>/dev/null || true)"
        CHROME_PATH="$CHROME_BIN_CANDIDATE"
        echo -e "${GREEN}✓ Local Google Chrome found!${NC}"
        echo -e "  Version: ${CHROME_VERSION}"
        echo -e "  Binary:  ${CHROME_PATH}"
    else
        echo -e "${RED}✗ Google Chrome binary not found in PATH${NC}"
        exit 1
    fi
else
    echo -e "${RED}✗ Unsupported OS: ${OS_TYPE}${NC}"
    exit 1
fi

# 2. Report key environment variables in current shell
echo -e "\nChecking environment variables..."
ENV_VARS=(
    "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD"
    "PUPPETEER_SKIP_DOWNLOAD"
    "PUPPETEER_SKIP_CHROMIUM_DOWNLOAD"
    "SE_AVOID_BROWSER_DOWNLOAD"
    "CHROME_BIN"
    "PUPPETEER_EXECUTABLE_PATH"
    "AGENT_BROWSER_EXECUTABLE_PATH"
)

for var in "${ENV_VARS[@]}"; do
    val="${!var-}"
    if [ -n "$val" ]; then
        echo -e "  ${GREEN}✓${NC} ${var}=${val}"
    else
        echo -e "  ${YELLOW}-${NC} ${var} (not set)"
    fi
done

# 3. Verify installed browser automation libraries can launch system Chrome
echo -e "\nChecking installed browser automation libraries..."
FOUND_ANY=false
LAUNCH_FAILED=false

# 3a. Node.js playwright / playwright-core
PW_NODE_PKG=""
if command -v node &>/dev/null; then
    if node -e "require('playwright')" &>/dev/null; then
        PW_NODE_PKG="playwright"
    elif node -e "require('playwright-core')" &>/dev/null; then
        PW_NODE_PKG="playwright-core"
    fi
fi

if [ -n "$PW_NODE_PKG" ]; then
    FOUND_ANY=true
    echo -e "${GREEN}✓ Found Node.js '${PW_NODE_PKG}' package. Testing launch...${NC}"
    if ! PW_PKG="$PW_NODE_PKG" node -e "
const { chromium } = require(process.env.PW_PKG);
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  console.log('  ✓ Node.js ' + process.env.PW_PKG + ' launched system Google Chrome! Version:', browser.version());
  await browser.close();
})().catch((err) => {
  console.error('  ✗ Node.js ' + process.env.PW_PKG + ' launch failed:', err.message);
  process.exit(1);
});
"; then
        LAUNCH_FAILED=true
    fi
fi

# 3b. Python playwright
if command -v python3 &>/dev/null && python3 -c "import playwright" &>/dev/null; then
    FOUND_ANY=true
    echo -e "${GREEN}✓ Found Python 'playwright' package. Testing launch...${NC}"
    if ! python3 -c "
import sys
from playwright.sync_api import sync_playwright
try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel='chrome', headless=True)
        print('  ✓ Python playwright launched system Google Chrome! Version:', b.version)
        b.close()
except Exception as e:
    print('  ✗ Python playwright launch failed:', e, file=sys.stderr)
    sys.exit(1)
"; then
        LAUNCH_FAILED=true
    fi
fi

# 3c. Node.js puppeteer / puppeteer-core
PP_NODE_PKG=""
if command -v node &>/dev/null; then
    if node -e "require('puppeteer-core')" &>/dev/null; then
        PP_NODE_PKG="puppeteer-core"
    elif node -e "require('puppeteer')" &>/dev/null; then
        PP_NODE_PKG="puppeteer"
    fi
fi

if [ -n "$PP_NODE_PKG" ]; then
    FOUND_ANY=true
    echo -e "${GREEN}✓ Found Node.js '${PP_NODE_PKG}' package. Testing launch...${NC}"
    if ! PP_PKG="$PP_NODE_PKG" CHROME_PATH="$CHROME_PATH" node -e "
const puppeteer = require(process.env.PP_PKG);
(async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  console.log('  ✓ Node.js ' + process.env.PP_PKG + ' launched system Google Chrome! Version:', await browser.version());
  await browser.close();
})().catch((err) => {
  console.error('  ✗ Node.js ' + process.env.PP_PKG + ' launch failed:', err.message);
  process.exit(1);
});
"; then
        LAUNCH_FAILED=true
    fi
fi

if [ "$FOUND_ANY" = false ]; then
    echo -e "${YELLOW}Notice: No Playwright or Puppeteer package is installed in the current directory or globally.${NC}"
    echo -e "When you install them in your projects, use ${BLUE}channel: 'chrome'${NC} or ${BLUE}executablePath${NC} to connect to this Chrome installation."
fi

if [ "$LAUNCH_FAILED" = true ]; then
    echo -e "\n${RED}✗ Verification failed: one or more installed libraries failed to launch system Chrome.${NC}"
    exit 1
fi

echo -e "\n${GREEN}Verification complete! System Chrome is ready.${NC}"

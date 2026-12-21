#!/usr/bin/env bash
set -euo pipefail

# Text formatting
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

DRY_RUN=false
for arg in "$@"; do
    case "$arg" in
        --dry-run|-n)
            DRY_RUN=true
            ;;
        -h|--help)
            echo "Usage: $(basename "$0") [--dry-run|-n]"
            exit 0
            ;;
        *)
            echo -e "${RED}✗ Unknown option: ${arg}${NC}" >&2
            echo "Usage: $(basename "$0") [--dry-run|-n]" >&2
            exit 1
            ;;
    esac
done

echo -e "${BLUE}=== System Chrome Environment Setup ===${NC}"
if [ "$DRY_RUN" = true ]; then
    echo -e "${YELLOW}(Dry-run mode: no files will be modified)${NC}"
fi

# 1. Detect Google Chrome on the system
echo -e "\nChecking for Google Chrome..."
CHROME_PATH=""
OS_TYPE="$(uname -s)"

if [ "$OS_TYPE" = "Darwin" ]; then
    CANDIDATE="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    if [ -x "$CANDIDATE" ]; then
        CHROME_PATH="$CANDIDATE"
        echo -e "${GREEN}✓ Google Chrome found at ${CHROME_PATH}${NC}"
    fi
elif [ "$OS_TYPE" = "Linux" ]; then
    CANDIDATE="$(command -v google-chrome || command -v google-chrome-stable || true)"
    if [ -n "$CANDIDATE" ]; then
        CHROME_PATH="$CANDIDATE"
        echo -e "${GREEN}✓ Google Chrome binary found at ${CHROME_PATH}${NC}"
    fi
fi

if [ -z "$CHROME_PATH" ]; then
    echo -e "${YELLOW}⚠ Warning: Google Chrome was not found at standard locations.${NC}"
    echo -e "Skip-download variables will still be configured; executable path variables will be skipped."
    echo -e "Please ensure Google Chrome is installed before running browser automation tools."
fi

# 2. Determine target shell profile
TARGET_PROFILE=""
case "${SHELL:-}" in
    */zsh)
        TARGET_PROFILE="$HOME/.zshrc"
        ;;
    */bash)
        if [ -f "$HOME/.bashrc" ]; then
            TARGET_PROFILE="$HOME/.bashrc"
        elif [ -f "$HOME/.bash_profile" ]; then
            TARGET_PROFILE="$HOME/.bash_profile"
        else
            TARGET_PROFILE="$HOME/.bashrc"
        fi
        ;;
    *)
        if [ -f "$HOME/.zshrc" ]; then
            TARGET_PROFILE="$HOME/.zshrc"
        elif [ -f "$HOME/.bashrc" ]; then
            TARGET_PROFILE="$HOME/.bashrc"
        elif [ -f "$HOME/.bash_profile" ]; then
            TARGET_PROFILE="$HOME/.bash_profile"
        else
            TARGET_PROFILE="$HOME/.profile"
        fi
        ;;
esac

echo -e "\nChecking shell configuration in ${TARGET_PROFILE}..."

# 3. Build desired variables list (NAME|VALUE)
VARS=(
    "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD|1"
    "PUPPETEER_SKIP_DOWNLOAD|true"
    "PUPPETEER_SKIP_CHROMIUM_DOWNLOAD|true"
    "SE_AVOID_BROWSER_DOWNLOAD|true"
)

if [ -n "$CHROME_PATH" ]; then
    VARS+=(
        "CHROME_BIN|\"${CHROME_PATH}\""
        "PUPPETEER_EXECUTABLE_PATH|\"${CHROME_PATH}\""
        "AGENT_BROWSER_EXECUTABLE_PATH|\"${CHROME_PATH}\""
    )
fi

LINES_TO_ADD=()
for entry in "${VARS[@]}"; do
    VAR_NAME="${entry%%|*}"
    VAR_VALUE="${entry#*|}"
    if [ -f "$TARGET_PROFILE" ] && grep -Eq "^[[:space:]]*(export[[:space:]]+)?${VAR_NAME}=" "$TARGET_PROFILE"; then
        echo -e "${GREEN}✓ ${VAR_NAME} is already configured in ${TARGET_PROFILE}${NC}"
    else
        echo -e "${YELLOW}+ ${VAR_NAME} will be set to ${VAR_VALUE}${NC}"
        LINES_TO_ADD+=("export ${VAR_NAME}=${VAR_VALUE}")
    fi
done

if [ "${#LINES_TO_ADD[@]}" -eq 0 ]; then
    echo -e "\n${GREEN}All environment variables are already configured. Nothing to change.${NC}"
    exit 0
fi

if [ "$DRY_RUN" = true ]; then
    echo -e "\n${BLUE}Planned additions to ${TARGET_PROFILE}:${NC}"
    echo "# Skip downloading bundled browser binaries and reuse system Chrome"
    for line in "${LINES_TO_ADD[@]}"; do
        echo "$line"
    done
    echo -e "\n${GREEN}Dry run complete! Re-run without --dry-run to apply changes.${NC}"
    exit 0
fi

{
    echo ""
    echo "# Skip downloading bundled browser binaries and reuse system Chrome"
    for line in "${LINES_TO_ADD[@]}"; do
        echo "$line"
    done
} >> "$TARGET_PROFILE"

echo -e "\n${GREEN}✓ Updated ${TARGET_PROFILE} with ${#LINES_TO_ADD[@]} variable(s).${NC}"
echo -e "Run ${BLUE}source ${TARGET_PROFILE}${NC} or open a new terminal tab to apply changes."

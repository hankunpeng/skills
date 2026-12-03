#!/bin/bash
set -euo pipefail

# Target paths
CLI_DIR="$HOME/.gemini/antigravity-cli"
STATUSLINE_DEST="$CLI_DIR/statusline.sh"
SETTINGS_FILE="$CLI_DIR/settings.json"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATUSLINE_SRC="$SCRIPT_DIR/statusline.sh"

echo "Installing custom statusline script..."
mkdir -p "$CLI_DIR"
cp "$STATUSLINE_SRC" "$STATUSLINE_DEST"
chmod +x "$STATUSLINE_DEST"
echo "Script installed to $STATUSLINE_DEST."

echo "Updating settings.json..."
if [ -f "$SETTINGS_FILE" ]; then
  if command -v jq >/dev/null 2>&1; then
    umask 077
    jq --arg dest "$STATUSLINE_DEST" '
      .statusLine = (
        (if (.statusLine | type) == "object" then .statusLine else {} end)
        | del(.refreshInterval)
        | .type = "command"
        | .command = $dest
        | .enabled = true
      )
    ' "$SETTINGS_FILE" > "$SETTINGS_FILE.tmp"
    chmod 600 "$SETTINGS_FILE.tmp"
    mv "$SETTINGS_FILE.tmp" "$SETTINGS_FILE"
    echo "settings.json updated successfully."
  else
    echo "Warning: jq is not installed. Please manually update settings.json to include:"
    echo '  "statusLine": {'
    echo '    "type": "command",'
    echo "    \"command\": \"$STATUSLINE_DEST\","
    echo '    "enabled": true'
    echo '  }'
  fi
else
  umask 077
  cat <<EOF > "$SETTINGS_FILE"
{
  "statusLine": {
    "type": "command",
    "command": "$STATUSLINE_DEST",
    "enabled": true
  }
}
EOF
  chmod 600 "$SETTINGS_FILE"
  echo "Created new settings.json at $SETTINGS_FILE."
fi

echo "Installation complete! Please reload the status bar in your agy terminal using:"
echo "  /statusline off"
echo "  /statusline on"

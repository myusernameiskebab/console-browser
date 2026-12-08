#!/usr/bin/env sh
# Console Browser launcher for Linux. Needs Node.js 20+ and Firefox.
cd "$(dirname "$0")" || exit 1
if [ ! -d node_modules/web-ext ]; then
  echo "Installing launcher dependencies..."
  npm install || exit 1
fi
exec node scripts/launch.mjs "$@"

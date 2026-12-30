#!/bin/zsh
cd "$(dirname "$0")" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  print '请先按部署说明安装 Node.js 24。'
  read 'reply?按回车退出'
  exit 1
fi
node launch.mjs || read 'reply?启动失败，按回车退出'

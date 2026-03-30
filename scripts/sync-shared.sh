#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARED_DIR="$ROOT_DIR/cloudfunctions/shared"

if [[ ! -d "$SHARED_DIR" ]]; then
  echo "未找到共享目录: $SHARED_DIR" >&2
  exit 1
fi

sync_function_shared() {
  local function_name="$1"
  local target_dir="$ROOT_DIR/cloudfunctions/$function_name/shared"

  if [[ ! -d "$ROOT_DIR/cloudfunctions/$function_name" ]]; then
    echo "[SKIP] 云函数不存在: $function_name"
    return
  fi

  rm -rf "$target_dir"
  mkdir -p "$target_dir"

  case "$function_name" in
    identify)
      cp "$SHARED_DIR/llm-client.js" "$target_dir/"
      cp "$SHARED_DIR/vector-search.js" "$target_dir/"
      ;;
    chat)
      cp "$SHARED_DIR/llm-client.js" "$target_dir/"
      cp "$SHARED_DIR/guardrail.js" "$target_dir/"
      ;;
    stream-chat)
      cp "$SHARED_DIR/llm-client.js" "$target_dir/"
      cp "$SHARED_DIR/guardrail.js" "$target_dir/"
      ;;
    passport)
      echo "[OK] passport 不依赖共享模块，已跳过"
      rm -rf "$target_dir"
      return
      ;;
    *)
      echo "[SKIP] 未配置共享模块同步规则: $function_name"
      rm -rf "$target_dir"
      return
      ;;
  esac

  echo "[OK] 已同步共享模块 -> $function_name"
}

sync_function_shared identify
sync_function_shared chat
sync_function_shared stream-chat
sync_function_shared passport

echo ""
echo "共享模块同步完成。"
echo "下一步请在微信开发者工具中上传并部署：identify、chat、passport。"

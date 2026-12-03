#!/usr/bin/env bash
# 前端产物预压缩：为 dist/assets 下所有 js/css 生成 .gz 与 .br，
# 让 nginx 的 gzip_static / brotli_static 直接命中预压缩文件。
#
# 为什么必须做：
#   nginx 的 gzip_static 只在磁盘上存在同名 .gz 时才命中；否则回退到
#   「实时 gzip」，每次请求都要压缩一遍。实测 3Mbps 机器上入口 JS
#   实时 gzip 耗时 0.48~0.56s，命中 .gz 后降到 0.048s（快 10 倍）。
#   brotli_static 同理：命中 .br 比 .gz 再省 12~20% 字节，且零 CPU。
#
# 用法： bash scripts/precompress-assets.sh [dist目录]
set -euo pipefail

DIST="${1:-dist}"
ASSETS="$DIST/assets"

if [ ! -d "$ASSETS" ]; then
  echo "错误：找不到资源目录 $ASSETS" >&2
  exit 1
fi

if ! command -v brotli >/dev/null 2>&1 && ! python3 -c 'import brotli' >/dev/null 2>&1; then
  echo "警告：未安装 brotli（apt install brotli 或 pip install brotli），仅生成 .gz" >&2
fi

gz_count=0
br_count=0

# 只处理 .js / .css；已存在的压缩副本先清掉，避免陈旧内容被命中
find "$ASSETS" -maxdepth 1 -type f \( -name '*.js.gz' -o -name '*.js.br' -o -name '*.css.gz' -o -name '*.css.br' \) -delete

for f in "$ASSETS"/*.js "$ASSETS"/*.css; do
  [ -f "$f" ] || continue
  name="$(basename "$f")"

  gzip -9 -c "$f" > "$f.gz"
  gz_count=$((gz_count + 1))

  if command -v brotli >/dev/null 2>&1; then
    brotli -q 11 -c "$f" > "$f.br"
    br_count=$((br_count + 1))
  elif python3 -c 'import brotli' >/dev/null 2>&1; then
    python3 - "$f" "$f.br" <<'PY'
import sys, brotli
src, dst = sys.argv[1], sys.argv[2]
with open(src, 'rb') as fh:
    data = fh.read()
with open(dst, 'wb') as fh:
    fh.write(brotli.compress(data, quality=11))
PY
    br_count=$((br_count + 1))
  fi
done

echo "预压缩完成：.gz ${gz_count} 个，.br ${br_count} 个 -> ${ASSETS}"
echo "提示：nginx 需开启 gzip_static on 与 brotli_static on，且已安装"
echo "      libnginx-mod-http-brotli-static（Debian 的 filter 包不含 static 子模块）。"

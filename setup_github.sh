#!/usr/bin/env bash
set -euo pipefail
mkdir -p .github/workflows
mv -f build-apk.yml .github/workflows/build-apk.yml
mv -f cloud-export.yml .github/workflows/cloud-export.yml
echo "Готово! Файлы CI перенесены в .github/workflows/. Запушь изменения в GitHub."

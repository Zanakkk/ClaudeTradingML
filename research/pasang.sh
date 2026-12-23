#!/usr/bin/env bash
# Pasang alat riset: unduh 3 repositori (versi terkunci) ke research/vendor + pustaka Python ke research/.venv
# Pakai: bash research/pasang.sh          (butuh git dan uv: https://docs.astral.sh/uv/)
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p vendor
ambil() { # pemilik/repo  commit
  local dir="vendor/${1##*/}"
  if [ ! -e "$dir" ]; then git init -q "$dir"; git -C "$dir" remote add origin "https://github.com/$1.git"; fi
  if [ "$(git -C "$dir" rev-parse -q --verify HEAD || true)" != "$2" ]; then
    GIT_LFS_SKIP_SMUDGE=1 git -C "$dir" fetch -q --depth 1 origin "$2"
    GIT_LFS_SKIP_SMUDGE=1 git -C "$dir" checkout -q --detach FETCH_HEAD
  fi
  echo "ok  $1"
}
ambil wilsonfreitas/awesome-quant c285428fce3da53b9a3b0c5ef3594310046a2b52
ambil stefan-jansen/machine-learning-for-trading bf5d2f7b05601e9c543e036f2d48cba0012c4c70
ambil Fincept-Corporation/FinceptTerminal 9eb912c0a31367c04e48dff5db128154d31a4b8a
uv sync --locked
echo "Selesai. Coba: uv run --project research python research/uji_bulanan.py"

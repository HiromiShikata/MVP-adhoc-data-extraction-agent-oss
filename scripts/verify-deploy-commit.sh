#!/usr/bin/env bash
set -euo pipefail

value=${1:-}
base_ref=${DEPLOY_BASE_REF:-origin/main}

if [[ -z "$value" ]]; then
  printf '%s\n' 'verify-deploy-commit: commit is required' >&2
  exit 1
fi

if [[ ! "$value" =~ ^[0-9a-f]{40}$ ]]; then
  printf '%s\n' 'verify-deploy-commit: a full 40-character lowercase commit SHA is required' >&2
  exit 1
fi

if ! git cat-file -e "${value}^{commit}" >/dev/null 2>&1; then
  printf '%s\n' 'verify-deploy-commit: commit not found' >&2
  exit 1
fi

if ! git merge-base --is-ancestor "$value" "$base_ref" >/dev/null 2>&1; then
  printf '%s\n' "verify-deploy-commit: commit is not contained in $base_ref" >&2
  exit 1
fi

printf '%s\n' "$value"

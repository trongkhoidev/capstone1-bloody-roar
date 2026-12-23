#!/usr/bin/env bash
set -eu

if [ "$#" -ne 1 ]; then
  echo "From the original source root, run: bash run-patch.sh correct.patch" >&2
  exit 2
fi

patch=$1
if [ ! -f "$patch" ] || [ ! -r "$patch" ]; then
  echo "Cannot read patch: $patch" >&2
  exit 1
fi

if ! command -v git >/dev/null; then
  echo "Install Git first. On Windows, open Git Bash." >&2
  exit 1
fi

export GIT_CEILING_DIRECTORIES="$(cd .. && pwd -P)"
if ! git apply --check -- "$patch"; then
  echo "Cannot apply patch in $PWD. Check the source version or try a fresh copy." >&2
  exit 1
fi

git apply -- "$patch"
echo "Applied $patch in $PWD. Review the changes and run the project tests."

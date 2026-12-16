#!/bin/sh
set -eu
cd "$(dirname "$0")/../../.."
docker build -t bloodyroar-test-runner:4 -f apps/worker/runner/Dockerfile apps/worker/runner
docker build -t bloodyroar-test-runner-python:4 -f apps/worker/runner/Dockerfile.python apps/worker/runner
docker build -t bloodyroar-lint-runner:1 -f apps/worker/runner/Dockerfile.lint apps/worker/runner
docker build -t bloodyroar-source-guard:1 -f apps/worker/guard/Dockerfile .
mkdir -p .data/clamav && chmod 777 .data/clamav
docker run --rm --user 0:0 -v "$PWD/.data/clamav:/var/lib/clamav" --entrypoint freshclam bloodyroar-source-guard:1 --stdout

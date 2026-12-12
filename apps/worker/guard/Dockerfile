FROM ghcr.io/gitleaks/gitleaks:v8.30.0 AS gitleaks
FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends clamav clamav-daemon clamdscan libarchive13 git && rm -rf /var/lib/apt/lists/*
COPY --from=gitleaks /usr/bin/gitleaks /usr/local/bin/gitleaks
COPY apps/worker/guard/scan.py apps/worker/guard/gitleaks.toml apps/worker/guard/fetch.py apps/worker/guard/clamd.py apps/worker/guard/clamd.conf /guard/
COPY apps/worker/src/runner/archive.py /guard/archive.py
USER 1000:1000
ENTRYPOINT ["python3", "-I"]

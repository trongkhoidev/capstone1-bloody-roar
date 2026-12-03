FROM oven/bun:1 AS bun
FROM node:22-bookworm-slim
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx
RUN BUN_INSTALL=/opt/bun bun add -g repomix@1.18.1 && ln -s /opt/bun/bin/repomix /usr/local/bin/repomix

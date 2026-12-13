# The server image only wraps a verified release (scripts/release.ts): nothing is compiled or installed here. deploy/prod/build-image.ts prepares
# the context. The base is pinned by digest so that staging and production build the same image.
FROM node:26-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f
ARG NOMOS_BUILD
ARG NOMOS_BUILD_COMMIT
LABEL org.opencontainers.image.title="NOMOS" \
      org.opencontainers.image.version="$NOMOS_BUILD" \
      org.opencontainers.image.revision="$NOMOS_BUILD_COMMIT"
ENV NODE_ENV=production \
    NOMOS_BUILD="$NOMOS_BUILD" \
    NOMOS_BUILD_COMMIT="$NOMOS_BUILD_COMMIT" \
    NOMOS_HTTP_HOST=0.0.0.0 \
    NOMOS_HTTP_ALLOW_NON_LOOPBACK=1
ADD nomos.tgz /opt/nomos/
WORKDIR /opt/nomos
# The webhook volume takes its owner from this directory.
RUN install -d -o node -g node /var/lib/nomos/webhooks
USER node
EXPOSE 8800
# /livez on purpose: a database that is down must not restart the server in a loop.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8800/livez').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "packages/server/dist/http-index.js"]

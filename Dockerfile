FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/ ./packages/
RUN npm ci && npm run build

FROM node:24-alpine

ARG NOMOS_BUILD=dev
ARG NOMOS_BUILD_COMMIT=
LABEL org.opencontainers.image.title="NOMOS" \
      org.opencontainers.image.version=$NOMOS_BUILD \
      org.opencontainers.image.revision=$NOMOS_BUILD_COMMIT
ENV NOMOS_BUILD=$NOMOS_BUILD \
    NOMOS_BUILD_COMMIT=$NOMOS_BUILD_COMMIT

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/
COPY packages/ui/package.json ./packages/ui/
RUN npm ci --omit=dev

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/server/dist ./packages/server/dist
COPY --from=builder /app/packages/ui/dist ./packages/ui/dist
ENTRYPOINT ["node", "packages/server/dist/http-index.js"]

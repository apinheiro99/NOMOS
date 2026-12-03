FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build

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
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
ENTRYPOINT ["node", "dist/nomos/http-index.js"]

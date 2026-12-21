FROM --platform=$BUILDPLATFORM node:22.24.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit
COPY . .
RUN npm run build

# Rebuild the upstream proxy release with the patched Go toolchain and the
# two patched dependency versions identified by the image vulnerability scan.
FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine AS caddy-build
ENV GOTOOLCHAIN=local
WORKDIR /build
RUN go mod init flowforge-caddy && \
    go get github.com/caddyserver/caddy/v2/cmd/caddy@v2.11.9 golang.org/x/net@v0.64.0 github.com/klauspost/compress@v1.20.2
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath \
    -ldflags '-X github.com/caddyserver/caddy/v2.CustomVersion=v2.11.9-flowforge' \
    -o /out/caddy github.com/caddyserver/caddy/v2/cmd/caddy

FROM caddy:2.11.9-alpine
COPY --from=caddy-build /out/caddy /usr/bin/caddy
COPY --from=build /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
RUN apk upgrade --no-cache && chown -R 1000:1000 /data /config /srv && caddy version
USER 1000:1000

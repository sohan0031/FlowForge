# Retain the official PostgreSQL entrypoint and rebuild its existing gosu
# privilege-drop helper with a patched Go toolchain.
FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine AS gosu-build
ENV GOTOOLCHAIN=local
# Upstream uses the non-semver tag 1.20 (commit 29b939a).
WORKDIR /build
RUN go mod init flowforge-gosu && go get github.com/tianon/gosu@v0.0.0-20261025094355-29b939aa5bd4
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -o /out/gosu github.com/tianon/gosu

FROM postgres:17-bookworm
COPY --from=gosu-build /out/gosu /usr/local/bin/gosu
RUN gosu --version && gosu postgres true

#!/bin/sh
set -eu
install -d -m 700 -o postgres -g postgres /tmp/flowforge-tls
install -m 600 -o postgres -g postgres /tls/server.key /tmp/flowforge-tls/server.key
install -m 644 -o postgres -g postgres /tls/server.crt /tmp/flowforge-tls/server.crt
exec docker-entrypoint.sh postgres -c ssl=on \
    -c ssl_cert_file=/tmp/flowforge-tls/server.crt \
    -c ssl_key_file=/tmp/flowforge-tls/server.key \
    -c hba_file=/etc/flowforge/pg_hba.conf \
    -c max_connections=40 -c shared_buffers=128MB

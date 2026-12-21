#!/bin/sh
set -eu
# The password is generated as 64 hexadecimal characters, so config quoting is unnecessary.
printf '%s' "$REDIS_PASSWORD" | grep -Eq '^[0-9a-f]{64}$'
install -d -m 700 -o redis -g redis /tmp/flowforge-tls
install -m 600 -o redis -g redis /tls/server.key /tmp/flowforge-tls/server.key
install -m 644 -o redis -g redis /tls/server.crt /tmp/flowforge-tls/server.crt
install -m 644 -o redis -g redis /tls/ca.crt /tmp/flowforge-tls/ca.crt
umask 077
cat > /tmp/flowforge-tls/redis.conf <<EOF
bind 0.0.0.0
protected-mode yes
port 0
tls-port 6379
tls-cert-file /tmp/flowforge-tls/server.crt
tls-key-file /tmp/flowforge-tls/server.key
tls-ca-cert-file /tmp/flowforge-tls/ca.crt
tls-auth-clients no
requirepass $REDIS_PASSWORD
appendonly yes
appendfsync everysec
maxmemory 192mb
maxmemory-policy noeviction
dir /data
EOF
chown redis:redis /tmp/flowforge-tls/redis.conf
exec docker-entrypoint.sh redis-server /tmp/flowforge-tls/redis.conf

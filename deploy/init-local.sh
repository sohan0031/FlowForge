#!/bin/sh
# Run from the repository root. Creates only fresh local configuration.
set -eu
umask 077
if [ -e .env.production ] || [ -e deploy/tls ]; then
    echo "Existing environment or TLS directory. Refusing to overwrite." >&2
    exit 1
fi
mkdir -p deploy/tls/database deploy/tls/redis
openssl req -x509 -newkey rsa:3072 -nodes -days 365 -subj "/CN=FlowForge internal CA" \
    -addext 'basicConstraints=critical,CA:TRUE' \
    -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout deploy/tls/ca.key -out deploy/tls/ca.crt 2>/dev/null
for service in database redis; do
    directory="deploy/tls/$service"
    openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$service" \
        -keyout "$directory/server.key" -out "$directory/server.csr" 2>/dev/null
    printf 'subjectAltName=DNS:%s\nextendedKeyUsage=serverAuth\n' "$service" > "$directory/extensions"
    openssl x509 -req -in "$directory/server.csr" -CA deploy/tls/ca.crt -CAkey deploy/tls/ca.key \
        -CAcreateserial -days 90 -sha256 -extfile "$directory/extensions" -out "$directory/server.crt" 2>/dev/null
    openssl verify -CAfile deploy/tls/ca.crt -verify_hostname "$service" "$directory/server.crt"
done
cp deploy/tls/ca.crt deploy/tls/redis/ca.crt
# The application runs as a non-root UID and needs only the public certificate.
chmod 755 deploy/tls
chmod 644 deploy/tls/ca.crt
{
    printf 'APP_ORIGIN=https://localhost\nPUBLIC_BIND=127.0.0.1\n'
    for name in POSTGRES_ADMIN_PASSWORD POSTGRES_PASSWORD REDIS_PASSWORD JWT_SECRET WEBHOOK_MASTER_KEY OPS_TOKEN RESET_PROVIDER_KEY; do
        printf '%s=%s\n' "$name" "$(openssl rand -hex 32)"
    done
    printf 'RESET_PROVIDER_URL=https://reset.example.invalid/deliver\nEXECUTION_MODE=queued\nWORKER_CONCURRENCY=2\n'
    printf 'TLS_DIR=./deploy/tls\nPROXY_SUBNET=172.31.247.0/24\nPROXY_DYNAMIC_RANGE=172.31.247.128/25\nPROXY_IP=172.31.247.2\n'
} > .env.production
echo "Generated private local configuration. Configure the real reset provider only for an authorized deployment."

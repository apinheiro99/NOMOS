#!/usr/bin/env bash
# Run as root by the deploy job before every deploy: makes a new host ready and keeps an existing one up to date. Safe to repeat.
#   install-host.sh <unpacked repository> <registry image> <bind address> <admin networks> <allowed hosts or ->
# The data folder is the only thing to back up: a host restored from a copy of it keeps its settings and secrets.
set -euo pipefail
SRC=$1 IMAGE=$2 BIND=$3 ADMIN=$4 HOSTS=${5#-}
DATA=${NOMOS_DATA:-/projects/nomos-private}
LIB=/usr/local/lib/nomos-deploy

repo() { # name key-url "deb line"
  curl -fsSL "$2" -o "/etc/apt/keyrings/$1.asc"
  echo "deb [signed-by=/etc/apt/keyrings/$1.asc] $3" >"/etc/apt/sources.list.d/$1.list"
  apt-get update -qq
}
need_docker() { ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; }
need_node() { ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; }
if need_docker || need_node; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq && apt-get install -qq -y ca-certificates curl >&2
  install -d -m 755 /etc/apt/keyrings
  . /etc/os-release
  if need_docker; then
    repo docker "https://download.docker.com/linux/$ID/gpg" "https://download.docker.com/linux/$ID $VERSION_CODENAME stable"
    apt-get install -qq -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >&2
  fi
  if need_node; then
    repo nodesource https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key "https://deb.nodesource.com/node_24.x nodistro main"
    apt-get install -qq -y nodejs >&2
  fi
fi

# A registry behind an internal CA: Docker and the server trust the CA sent by the deploy job.
if [ -f "$SRC/registry-ca.crt" ]; then
  install -D -m 644 "$SRC/registry-ca.crt" "/etc/docker/certs.d/${IMAGE%%/*}/ca.crt"
  install -D -m 644 "$SRC/registry-ca.crt" /usr/local/share/ca-certificates/nomos-registry-ca.crt
  update-ca-certificates >&2
fi

install -d -m 755 "$LIB/deploy"
rm -rf "$LIB/deploy/prod"
cp -r "$SRC/deploy/prod" "$LIB/deploy/prod"
install -m 644 "$SRC/package.json" "$LIB/package.json"
install -m 755 "$SRC/deploy/prod/nomos-deploy" /usr/local/sbin/nomos-deploy

install -d -m 755 "$DATA"
if [ ! -f "$DATA/server.conf" ]; then
  if [ -f /etc/nomos-deploy.conf ]; then
    install -m 600 /etc/nomos-deploy.conf "$DATA/server.conf"
  else
    printf '%s\n' "REGISTRY_IMAGE=$IMAGE" "ROOT=$DATA" "PRIVATE=$DATA" "BIND=$BIND" "ADMIN_ALLOW_FROM=$ADMIN" "ALLOWED_HOSTS=$HOSTS" >"$DATA/server.conf"
    chmod 600 "$DATA/server.conf"
  fi
fi
rm -f /etc/nomos-deploy.conf
# The tunnel is no longer a host setting.
sed -i '/^TUNNEL=/d' "$DATA/server.conf"

if [ ! -f "$DATA/.env" ]; then
  seed=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
  (umask 077; printf '%s=%s\n' POSTGRES_PASSWORD "$seed" DATABASE_URL "postgres://nomos:$seed@nomos-postgres:5432/nomos" >"$DATA/.env")
fi

# Webhook captures live in the data folder, owned by the user of the server image. The old volume is copied once and left alone.
if [ ! -d "$DATA/webhooks" ]; then
  old=$(docker volume inspect nomos_webhooks --format '{{.Mountpoint}}' 2>/dev/null || true)
  install -d -m 755 "$DATA/webhooks"
  [ -z "$old" ] || cp -a "$old/." "$DATA/webhooks/"
  chown -R 1000:1000 "$DATA/webhooks"
fi

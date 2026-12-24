#!/usr/bin/env sh
# Install pinned gitleaks and trivy on a Linux x86_64 CI runner.
# Checksums are pinned here, not taken from the release: a compromised release cannot change them.
set -eu

TRIVY_VERSION="0.77.0"
TRIVY_SHA256="c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6"
GITLEAKS_VERSION="8.30.1"
GITLEAKS_SHA256="551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb"

BIN_DIR="${BIN_DIR:-$HOME/.local/bin}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
mkdir -p "$BIN_DIR"

install_tool() {
    name="$1" url="$2" sha="$3"
    archive="$TMP_DIR/$name.tar.gz"
    curl -fsSL -o "$archive" "$url"
    echo "$sha  $archive" | sha256sum -c -
    tar -xzf "$archive" -C "$TMP_DIR" "$name"
    install -m 0755 "$TMP_DIR/$name" "$BIN_DIR/$name"
}

install_tool trivy \
    "https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}/trivy_${TRIVY_VERSION}_Linux-64bit.tar.gz" \
    "$TRIVY_SHA256"
install_tool gitleaks \
    "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz" \
    "$GITLEAKS_SHA256"

"$BIN_DIR/trivy" --version
"$BIN_DIR/gitleaks" version

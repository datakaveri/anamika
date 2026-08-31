#!/usr/bin/env bash
#
# Build the guest attestation client on a fresh Confidential VM.
#
# The enclave repo kept this whole directory gitignored, so the only copy of a
# working build lived on the VMs themselves — rebuilding a node meant
# reconstructing it by hand from a running one. Everything needed is committed
# here instead, and this script turns a bare CVM into one that can mint tokens.
#
# Run from this directory:   ./setup.sh
#
set -euo pipefail

# Pinned rather than "latest": the library version is part of what the machine
# is, and a silent upgrade underneath a measured deployment is exactly the kind
# of drift that invalidates a reference value nobody thought to republish.
DEB_VERSION="1.1.2"
DEB_SHA256="53d061f9c29459deca65a7cb4916f32bacc2fa53dc6d6f705518cfca6c0ffd0b"
DEB_URL="https://packages.microsoft.com/repos/azurecore/pool/main/a/azguestattestation1/azguestattestation1_${DEB_VERSION}_amd64.deb"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$HERE"

echo "==> Checking this is actually a confidential VM"
if [[ ! -e /dev/tpmrm0 ]]; then
    echo "No /dev/tpmrm0 — this host has no vTPM, so it cannot attest." >&2
    exit 1
fi

echo "==> Installing build dependencies"
sudo apt-get update -qq
sudo apt-get install -y -qq \
    build-essential cmake pkg-config \
    libcurl4-openssl-dev libjsoncpp-dev libboost-all-dev nlohmann-json3-dev \
    tpm2-tools

echo "==> Installing azguestattestation1 ${DEB_VERSION}"
if dpkg -s azguestattestation1 2>/dev/null | grep -q "^Version: ${DEB_VERSION}$"; then
    echo "    already installed"
else
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    curl -fsSL "$DEB_URL" -o "$tmp/azga.deb"
    # Verified before install: this .deb is loaded into a process that handles
    # the attestation, so an unverified download would sit inside the trust
    # boundary the whole design rests on.
    echo "${DEB_SHA256}  ${tmp}/azga.deb" | sha256sum -c -
    sudo dpkg -i "$tmp/azga.deb"
fi

echo "==> Building AttestationClient"
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release >/dev/null
cmake --build build -j"$(nproc)" >/dev/null
cp build/AttestationClient ./AttestationClient

echo
echo "Built: $HERE/AttestationClient"
echo "Run it with ATTEST_PUBLIC_KEY_PATH and ATTEST_PCR_VALUES_PATH set;"
echo "enclave/attestation.py does that for you."

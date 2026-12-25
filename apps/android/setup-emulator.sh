#!/usr/bin/env bash
# Set up a headless Android 35 emulator for testing this app.
#
# KVM is required for usable speed. Without /dev/kvm (e.g. a host VM
# that hides SVM), the emulator still runs under TCG software
# emulation, which is very slow to boot; ANDROID_I_WANT_MY_TCG=yes
# forces that mode. The AVD lives under $ANDROID_AVD_HOME (default
# ~/.android/avd), which must have several GB free.
set -euo pipefail
export ANDROID_HOME="${ANDROID_HOME:-$HOME/android-sdk}"
export JAVA_HOME="${JAVA_HOME:-/usr/lib/jvm/java-17-openjdk-amd64}"
SDKMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
AVDMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager"
EMULATOR="$ANDROID_HOME/emulator/emulator"

"$SDKMANAGER" --sdk_root="$ANDROID_HOME" "emulator" \
  "system-images;android-35;google_apis;x86_64"

if ! "$AVDMANAGER" list avd 2>/dev/null | grep -q "Name: omp-remote"; then
  printf 'no\n' | "$AVDMANAGER" create avd --name omp-remote \
    --package "system-images;android-35;google_apis;x86_64" \
    --abi x86_64 --tag google_apis
fi

# Headless, TCG-tolerant defaults (4 cores, 2 GB, 2 GB data partition).
CONFIG="${ANDROID_AVD_HOME:-$HOME/.android/avd}/omp-remote.avd/config.ini"
python3 - "$CONFIG" <<'PY'
import pathlib, sys
p = pathlib.Path(sys.argv[1]); t = p.read_text()
for k, v in [("hw.cpu.ncore", "4"), ("hw.ramSize", "2048"),
             ("vm.heapSize", "1024"), ("disk.dataPartition.size", "2G"),
             ("userdata.useQcow2", "yes"), ("hw.gpu.enabled", "no")]:
    t = "\n".join(l for l in t.splitlines() if not l.startswith(k + "=")) + f"\n{k}={v}\n"
p.write_text(t)
PY

if [ ! -e /dev/kvm ]; then
  export ANDROID_I_WANT_MY_TCG=yes
  echo "No /dev/kvm: forcing TCG software emulation (slow boot)."
fi
exec "$EMULATOR" -avd omp-remote -no-window -no-audio -gpu swiftshader \
  -accel off -no-snapshot "$@"

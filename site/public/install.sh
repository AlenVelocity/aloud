#!/bin/sh
# Installs the latest Aloud for macOS into Applications, in place of any older
# one, and opens it.
#
#   curl -fsSL https://aloud.alen.is/install.sh | sh
#
# Aloud isn't signed with an Apple certificate, so macOS stops a copy that a
# browser downloaded. It only checks files a browser has marked, and curl
# doesn't mark them, so a copy installed this way opens straight away.
#
# In order: it downloads the release from GitHub, checks it against the checksum
# published with it, closes Aloud if it is open, deletes the old Aloud.app,
# copies the new one and opens it. Your settings are kept.

set -eu

APP="Aloud"
REPO="AlenVelocity/aloud"

say() { printf '%s\n' "$*"; }
fail() { printf 'Install failed: %s\n' "$*" >&2; exit 1; }

# Everything runs from here, so a download cut off halfway runs nothing.
main() {
  [ "$(uname -s)" = "Darwin" ] || fail "this installs the Mac app. For Windows, download it from https://github.com/$REPO/releases/latest"
  # A terminal running under Rosetta says x86_64 on Apple silicon too, so ask the chip.
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ] || fail "the ready-made app is for Apple silicon. On an Intel Mac, build it: https://github.com/$REPO#build-it-yourself"
  [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 13 ] || fail "Aloud needs macOS 13 or later"

  # GitHub sends /releases/latest on to the newest tag, e.g. .../tag/v0.1.0.
  tag_url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest") ||
    fail "could not reach GitHub"
  tag=${tag_url##*/}
  version=${tag#v}
  [ -n "$version" ] && [ "$version" != "latest" ] && [ "$version" != "releases" ] || fail "could not find the latest release"

  file="$APP-$version-mac-arm64.zip"
  from="https://github.com/$REPO/releases/download/$tag"
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT INT TERM

  say "Downloading $APP $version..."
  curl -fL --progress-bar -o "$work/$file" "$from/$file" || fail "could not download $file"
  curl -fsSL -o "$work/SHA256SUMS" "$from/SHA256SUMS" || fail "could not download the checksums"
  (cd "$work" && grep " $file\$" SHA256SUMS | shasum -a 256 -c - >/dev/null 2>&1) || fail "the download is damaged. Try again"
  ditto -x -k "$work/$file" "$work/app" || fail "could not open $file"
  [ -d "$work/app/$APP.app" ] || fail "$file has no $APP.app"

  # /Applications when this account can write there, otherwise ~/Applications.
  dest="/Applications"
  if [ ! -w "$dest" ]; then
    dest="$HOME/Applications"
    mkdir -p "$dest"
  fi

  # A copy that is running would keep its files open.
  if pgrep -xq "$APP"; then
    say "Closing the $APP that is open..."
    pkill -x "$APP" || true
    i=0
    while pgrep -xq "$APP" && [ "$i" -lt 20 ]; do sleep 0.25; i=$((i + 1)); done
  fi

  say "Installing to $dest/$APP.app..."
  rm -rf "$dest/$APP.app"
  ditto "$work/app/$APP.app" "$dest/$APP.app"

  open "$dest/$APP.app"
  say "$APP $version is installed and open. Play something in Apple Music."
  say "macOS will ask if Aloud may control Music. Allow it, or Aloud can't see what's playing."
}

main "$@"

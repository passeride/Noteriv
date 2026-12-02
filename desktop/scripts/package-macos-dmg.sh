#!/usr/bin/env bash
set -euo pipefail

bundle=src-tauri/target/universal-apple-darwin/release/bundle
app="$bundle/macos/Noteriv.app"
version=$(plutil -extract CFBundleShortVersionString raw -o - "$app/Contents/Info.plist")
lipo -verify_arch arm64 x86_64 "$app/Contents/MacOS/noteriv"

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto "$app" "$stage/Noteriv.app"
ln -s /Applications "$stage/Applications"

mkdir -p "$bundle/dmg"
dmg="$bundle/dmg/Noteriv_${version}_universal.dmg"
# Create the image from a directory without mounting it or scripting Finder.
hdiutil create -ov -volname Noteriv -fs HFS+ -format UDZO -srcfolder "$stage" "$dmg"
hdiutil verify "$dmg"

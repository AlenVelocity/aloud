#!/bin/sh
# Makes the Mac player for both kinds of Mac.
cd "$(dirname "$0")" && mkdir -p ../bin
swiftc -O -swift-version 5 -target arm64-apple-macos13 player.swift -o ../bin/player-arm64 && swiftc -O -swift-version 5 -target x86_64-apple-macos13 player.swift -o ../bin/player-x86 \
  && lipo -create ../bin/player-arm64 ../bin/player-x86 -output ../bin/player-mac && rm ../bin/player-arm64 ../bin/player-x86 && codesign -s - -f ../bin/player-mac && echo built

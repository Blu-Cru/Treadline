#!/bin/sh
# Regenerate spec/examples/*.path.json from js/core/examples.js:   sh visualizer/test/write-examples.sh
cd "$(dirname "$0")/.." || exit 1
JSC="${JSC:-/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc}"
mkdir -p ../spec/examples
for id in $("$JSC" -m test/write-examples.js -- list); do
  "$JSC" -m test/write-examples.js -- "$id" > "../spec/examples/$id.path.json" && echo "wrote spec/examples/$id.path.json"
done

#!/bin/sh
# Run every unit test headlessly with JavaScriptCore:   sh visualizer/test/run.sh
cd "$(dirname "$0")/.." || exit 1
JSC="${JSC:-/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc}"
exec "$JSC" -m test/all.test.js

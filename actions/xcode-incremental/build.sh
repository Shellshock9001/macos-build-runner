#!/usr/bin/env bash
set -euo pipefail
: "${PROJECT:?}" "${SCHEME:?}" "${DESTINATION:?}" "${CONFIGURATION:?}" "${DERIVED_DATA:?}" "${BUILD_LOG:?}"
case "$PROJECT" in
  *.xcodeproj) kind=-project;;
  *.xcworkspace) kind=-workspace;;
  *) echo 'Choose an Xcode project or workspace' >&2; exit 2;;
esac
test -d "$PROJECT"
mkdir -p "$DERIVED_DATA" "$(dirname "$BUILD_LOG")"
# The worker must have an exclusive project workspace. No clean, no global
# cache and no signing. Xcode owns incremental invalidation of its outputs.
xcodebuild "$kind" "$PROJECT" -scheme "$SCHEME" -configuration "$CONFIGURATION" \
  -destination "$DESTINATION" -derivedDataPath "$DERIVED_DATA" \
  CODE_SIGNING_ALLOWED=NO -showBuildTimingSummary build 2>&1 | tee "$BUILD_LOG"

#!/bin/sh
# Production builds deploy the Convex functions, then build Next.js with the
# deployment's URL in NEXT_PUBLIC_CONVEX_URL. Without a deploy key (previews)
# the app builds local-only.
set -e
if [ -n "$CONVEX_DEPLOY_KEY" ]; then
  npx convex deploy --cmd "next build" --cmd-url-env-var-name NEXT_PUBLIC_CONVEX_URL
else
  next build
fi

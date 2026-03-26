#!/bin/bash
# Sync shared modules into each cloud function that needs them
# Run this before deploying cloud functions

SHARED_DIR="cloudfunctions/shared"

# identify needs: llm-client, vector-search
mkdir -p cloudfunctions/identify/shared
cp "$SHARED_DIR/llm-client.js" cloudfunctions/identify/shared/
cp "$SHARED_DIR/vector-search.js" cloudfunctions/identify/shared/

# chat needs: llm-client, guardrail
mkdir -p cloudfunctions/chat/shared
cp "$SHARED_DIR/llm-client.js" cloudfunctions/chat/shared/
cp "$SHARED_DIR/guardrail.js" cloudfunctions/chat/shared/

echo "Shared modules synced to cloud functions."

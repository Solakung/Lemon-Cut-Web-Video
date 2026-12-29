#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
PORT="${PORT:-8787}"
echo "Starting Lemon-Cut NotebookLM Video Studio on http://localhost:${PORT}"
python3 -m uvicorn backend.main:app --host 0.0.0.0 --port "${PORT}"

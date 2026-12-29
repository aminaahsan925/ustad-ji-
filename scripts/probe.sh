#!/bin/bash
# In Cloud Shell: bash scripts/probe.sh PROJECT_ID [thinking level]
python3 -m venv ~/pv && ~/pv/bin/pip -q install -r requirements.txt httpx
GOOGLE_CLOUD_PROJECT=$1 GEMINI_THINKING=${2:-low} ~/pv/bin/python -m scripts.gemini_probe > ~/probe.txt 2>&1
cut -c1-420 ~/probe.txt | tail -60

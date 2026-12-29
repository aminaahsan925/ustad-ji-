#!/bin/bash
# Deploys Ustad Ji to Cloud Run with Gemini. Run in Cloud Shell: bash scripts/deploy_cloud_run.sh PROJECT_ID
# Safe to run again. No keys: the app signs in to Gemini through its own service account.
set -e
P=${1:?Give the project ID}; REGION=us-central1; NAME=ustad-ji
SA=ustad-ji-agent@$P.iam.gserviceaccount.com
gcloud config set project "$P" -q
echo "1/4 Turning on the Google services"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com aiplatform.googleapis.com
echo "2/4 Service account that can only use Gemini"
if ! gcloud iam service-accounts describe "$SA" >/dev/null 2>&1; then
  gcloud iam service-accounts create ustad-ji-agent
  sleep 15
fi
gcloud projects add-iam-policy-binding "$P" --member="serviceAccount:$SA" --role=roles/aiplatform.user --condition=None -q >/dev/null
echo "3/4 Building and deploying, about 3 to 5 minutes"
gcloud run deploy "$NAME" --source . --region "$REGION" --allow-unauthenticated --max-instances 1 --memory 1Gi --timeout 300 \
  --service-account "$SA" --set-env-vars "GOOGLE_CLOUD_PROJECT=$P,GOOGLE_CLOUD_LOCATION=global" -q
echo "4/4 Checking"
URL=$(gcloud run services describe "$NAME" --region "$REGION" --format='value(status.url)')
curl -s "$URL/api/health"; echo; echo "LIVE: $URL"

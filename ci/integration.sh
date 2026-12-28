#!/bin/bash
set -euo pipefail
work=$(mktemp -d)
export WORK="$work"
pg=$(openssl rand -hex 16)
export KEY_PASSWORD=$(openssl rand -hex 16)
export AWS_ACCESS_KEY_ID=$(openssl rand -hex 10)
export AWS_SECRET_ACCESS_KEY=$(openssl rand -hex 24)
export S3_ENDPOINT=http://127.0.0.1:19000 S3_BUCKET=akte AWS_REGION=us-east-1
export DATABASE_URL="postgresql://postgres:$pg@127.0.0.1:15432/postgres"
cleanup(){
 if [[ -n "${app:-}" ]]; then kill "$app" || true; fi
 docker rm -f "pg-$$" "s3-$$" "kc-$$" >/dev/null 2>&1 || true
 rm -f "$work/realm.json"
}
trap cleanup EXIT
node ci/realm.mjs
docker run --name "pg-$$" -d -p 127.0.0.1:15432:5432 -e POSTGRES_PASSWORD="$pg" postgres:17
docker run --name "s3-$$" -d -p 127.0.0.1:19000:9000 -e MINIO_ROOT_USER="$AWS_ACCESS_KEY_ID" -e MINIO_ROOT_PASSWORD="$AWS_SECRET_ACCESS_KEY" elestio/minio@sha256:25348a257f1ece1b192f25f6cd9854618fa86422ac87b494b5d4e629c556d4bd server /data
docker run --name "kc-$$" -d -p 127.0.0.1:18080:8080 -v "$work/realm.json:/opt/keycloak/data/import/akte-realm.json:ro" quay.io/keycloak/keycloak:26.4 start-dev --import-realm
waitfor(){ curl --retry 40 --retry-delay 2 --retry-all-errors -fsS "$1" -o /dev/null; }
waitfor "$S3_ENDPOINT/minio/health/ready"
node --input-type=module -e "import {S3Client,CreateBucketCommand} from '@aws-sdk/client-s3';await new S3Client({endpoint:process.env.S3_ENDPOINT,forcePathStyle:true}).send(new CreateBucketCommand({Bucket:'akte'}))"
npx prisma migrate deploy
npm run seed
npm install --prefix "$work" --ignore-scripts axe-core@4.10.3
printf 'Example' > "$work/sample.txt"
python3 ci/docx.py
DEMO_MODE=true node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3318 &
app=$!
waitfor http://127.0.0.1:3318/
npm test
kill "$app"
wait "$app" || true
export OIDC_ISSUER=http://127.0.0.1:18080/realms/akte
export OIDC_JWKS=$OIDC_ISSUER/protocol/openid-connect/certs
export OIDC_CLIENT_ID=akte OIDC_AUDIENCE=akte APP_ORIGIN=http://127.0.0.1:3319 DEMO_MODE=false
waitfor "$OIDC_ISSUER/.well-known/openid-configuration"
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3319 &
app=$!
waitfor "$APP_ORIGIN"
node ci/provider.mjs
pwsh -File validate.ps1 "$work/export.xml"


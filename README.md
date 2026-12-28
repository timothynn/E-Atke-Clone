# E-Akte Bund

Local records workspace built with Next.js, PostgreSQL and Prisma. Use synthetic data in demo mode. The app is an independent implementation of the supplied brief. No official federal system, conformance suite or provider is bundled.

## Local startup

Use Node 22.12+ and PostgreSQL 17. Point DATABASE_URL in an untracked .env file at a dedicated empty database. For example, with a local password of your choice, use `postgresql://postgres:PASSWORD@127.0.0.1:55486/postgres`. URL-encode the password.

```powershell
npm ci
npx prisma generate
npx prisma migrate deploy
npm run seed
npm run dev -- --hostname 127.0.0.1
```

For an optimized build use `npm run build` then `npm start -- --hostname 127.0.0.1`. Stop any running server before regenerating Prisma on Windows. The seed runs in one database transaction and skips databases with existing users.

## Using the workspace

- Click a record title to open it. Click the rest of a row to inspect it.
- Switch roles using the name in the header. Anna edits cases and drafts. Martin handles assigned signatures. Laura manages the plan, lifecycle and export. Jonas can override workflows and inspect the global audit trail.
- Select a plan node then use the plus beside a parent to add a child. Each child code extends the parent by one digit. The plus beside the section heading creates a root.
- Create unfiled documents under Drafts. A selected upload takes precedence over inline text. Only the owner can open a personal draft. Search covers current UTF-8 text, titles and references. Binary files have no OCR or full-text extraction.
- Closing pauses open work. Reopening restores it. Disposal becomes available on the UTC anniversary of closure plus the retention period. It marks records for review without destroying data.
- Export includes filed records only. The official XDOMEA 3.0.0 message uses the Abgabe.Abgabe.0401 root. CI validates the download against the XSD. Confirm the recipient's exchange profile separately. A signature records an authenticated workflow decision, without a digital certificate.

## Deployment configuration

See [deployment instructions](DEPLOY.md) for the container, direct Keycloak login, object storage and schema validation. The following describes the optional bearer gateway setup.

Demo mode allows any visitor to select any demo identity. Keep it on loopback. Set DEMO_MODE=false for a protected deployment. Configure OIDC_ISSUER, OIDC_JWKS and OIDC_AUDIENCE, and put the app behind an authenticating gateway that supplies a verified-email bearer JWT on all requests including downloads. The gateway must strip client-supplied Authorization headers and preserve the public host. Provision users with matching email, role and unit in PostgreSQL. The application verifies the JWT and reads authorization from the database. The gateway owns interactive login and logout.

Files default to the local uploads directory. Persist it alongside database backups. For S3 or MinIO set S3_BUCKET, AWS_REGION, optional S3_ENDPOINT, and supply credentials through the AWS SDK provider chain. Keep the bucket private. Choose storage before seeding. Existing objects are not copied when changing backends. Set a request size limit at the gateway and add malware scanning before accepting untrusted files.

Use separate migration and runtime database credentials. Restrict audit permissions to SELECT and INSERT. The database trigger blocks ordinary edits and the application verifies the hash chain. An independent immutable backup is required to detect privileged tampering or truncation. The UI loads the authorized dataset at once. Test sizing and introduce pagination before large deployments.

## Acceptance tests

Use a separate migrated, seeded test database. The suite writes persistent records. In one shell set DATABASE_URL to the test database and start the built server using `npm start -- --hostname 127.0.0.1 --port 3318`. In a second shell run `npm test` with Google Chrome installed. Run `npx tsc --noEmit` for a separate type check.


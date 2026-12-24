# Security fixes: deployment notes

These changes do not rotate the master key or deploy themselves from a pull request.

## Production deployment preparation

`jwt_secret` protects existing encrypted settings as well as tokens. **Preserve its exact current value.** Replacing it can make stored credentials unreadable. Keep an access-controlled backup before any production change.

The authorized deployment workflow records the active Worker version and a D1 Time Travel recovery bookmark before any mutation. It prepares the additive `credential_version` column and copies the exact current readable legacy values into new Secrets named `CLOUD_MAIL_MASTER_SECRET` and `CLOUD_MAIL_BOOTSTRAP_PASSWORD`. New names avoid Cloudflare's variable/secret binding-name conflict. The old code continues using its original variables during preparation; the new code prefers the new Secrets. Deployment removes the old ordinary variables. Existing legacy bindings already of type Secret remain supported without attempting to retrieve their hidden values.

No new key is generated. Secret values stay within the authorized runner process and Cloudflare's authenticated API, are registered with the Actions log masker, and are excluded from the recovery artifact and reports. Do not paste values into issues, commits, logs or command-line arguments. Unknown or missing production bindings stop the release rather than creating a replacement. New installations must provision Secret bindings before using this existing-installation workflow.

The manual workflow input `prepare_only: true` runs only recovery recording, secret/schema preparation and validation. It does not deploy code. The production concurrency group prevents this preparation from racing another deployment from this workflow. The recovery artifact contains only version/database/bookmark metadata and is retained for seven days; D1 Time Travel remains subject to the account's retention window. It is not an offline database export. Restoring a database can discard newer mail, so do not restore data merely to roll back this additive schema change.

The repository templates contain no sensitive values. For local development use a gitignored `mail-worker/.dev.vars` containing local-only `CLOUD_MAIL_MASTER_SECRET` (at least the strength required by `master-key.js`) and `CLOUD_MAIL_BOOTSTRAP_PASSWORD`, or the compatible legacy names. Never use production values locally. `JWT_SECRET` / `PASSWORD` GitHub Actions variables are not used to rewrite TOML. A post-deployment API check verifies the release commit, 100% rollout, required Secret types and removal of legacy plain-text values.

## Application password migration

The idempotent startup migration adds `imap_password.credential_version` with default 1 and verifies it exists. Resetting a password or changing its enabled state increments the version atomically. Tokens minted before this change lack a version and must reauthenticate; password records and their hashes are preserved. A reset or disable/re-enable cannot revive an older token.

## Realtime authorization

WebSocket authorization is rechecked for every notification and heartbeat, including after Durable Object hibernation. Sessions created before the upgrade lack attachments and are closed; clients reconnect normally. Revocation visibility is subject to Workers KV consistency/propagation; this does not promise instantaneous global logout. An authorization lookup failure closes the affected socket without sending data.

## MCP authentication results

The default authenticated-code lookup requires DMARC pass. Separate SPF and DKIM passes are not evidence of alignment. The existing explicit unauthenticated opt-in remains available with its warning.

Run `node --test test/security-regression.test.mjs` from `mail-worker` before deploying. The IMAP/SMTP gateway has a separate source fix and test suite and must be updated before it is put into service.

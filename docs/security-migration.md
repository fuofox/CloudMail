# Security fixes: deployment notes

These changes do not rotate the master key or deploy themselves from a pull request.

## Required before the next production deployment

`jwt_secret` protects existing encrypted settings as well as tokens. **Preserve its exact current value.** Replacing it can make stored credentials unreadable. Keep an access-controlled backup before any production change.

In the Cloudflare Worker Settings → Variables and Secrets, convert `jwt_secret` and `password` from ordinary text variables to Secrets, using the exact existing values. Verify both binding types are Secret. Do not paste values into issues, commits, logs or command-line arguments. The deployment workflow performs a read-only binding-type check and stops if migration has not been completed. It does not generate, upload or rotate secrets. For a new Worker, provision these secret bindings before enabling this workflow. Existing Worker Secrets are retained by Wrangler deployments.

The repository templates no longer contain either value. For local development use a gitignored `mail-worker/.dev.vars` containing local-only `jwt_secret` (at least the length required by `master-key.js`) and `password`. Never use production values locally. The `JWT_SECRET` / `PASSWORD` GitHub Actions variables are no longer used to rewrite TOML.

## Application password migration

The idempotent startup migration adds `imap_password.credential_version` with default 1 and verifies it exists. Resetting a password or changing its enabled state increments the version atomically. Tokens minted before this change lack a version and must reauthenticate; password records and their hashes are preserved. A reset or disable/re-enable cannot revive an older token.

## Realtime authorization

WebSocket authorization is rechecked for every notification and heartbeat, including after Durable Object hibernation. Sessions created before the upgrade lack attachments and are closed; clients reconnect normally. Revocation visibility is subject to Workers KV consistency/propagation; this does not promise instantaneous global logout. An authorization lookup failure closes the affected socket without sending data.

## MCP authentication results

The default authenticated-code lookup requires DMARC pass. Separate SPF and DKIM passes are not evidence of alignment. The existing explicit unauthenticated opt-in remains available with its warning.

Run `node --test test/security-regression.test.mjs` from `mail-worker` before deploying. The IMAP/SMTP gateway has a separate source fix and test suite and must be updated before it is put into service.

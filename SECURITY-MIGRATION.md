# Credential-context security update

The gateway is not deployed in the audited installation. Apply this source fix before putting it into service.

Previously a mailbox-global session cache allowed one application password's connection to use another password's token. Adapter IDs and mail caches now carry a process-local opaque context keyed to the verified mailbox and application password. No plaintext password is embedded in those IDs. A revoked credential cannot fall back to a different credential. SMTP uses the same credential-isolated client.

Mail cache hits revalidate authorization against the Worker before returning data. This adds an API round trip for cached reads, but preserves the Worker-side password revocation and credential-version checks. Transient authorization lookup failures deny the read. Source-level credential contexts are bounded to 1,000 entries; evicted connections must reconnect. Existing IMAP connections must reconnect when upgrading.

`patches/apply-imap-patches.mjs` must run after dependency installation. It binds both LOGIN and AUTHENTICATE PLAIN credentials to their connection's mailbox context, is idempotent, and fails if the security-critical anchors change. The existing Dockerfile already executes this patch.

Validation:

```sh
node patches/apply-imap-patches.mjs
npm run verify
node scripts/verify-credential-isolation.mjs
```

The additional verification uses synthetic credentials, an offline Worker mock and loopback-only IMAP sockets. It is not a production connectivity test. Deploy the matching CloudMail application-password version fix as well before enabling the gateway.

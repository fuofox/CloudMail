# Security findings index

| id | status | severity | location | title |
|---|---|---|---|---|
| A1 | fixed | Critical | mail-worker/src/index.js:39 | KV backend /oss anonymous read of setting/session/public token |
| A2 | fixed | High | mail-worker/src/service/oauth-service.js:13 | OAuth bindUser did not verify identity ownership |
| A3 | fixed | High | mail-worker/src/template/email-html.js:67 | Telegram preview body style injection XSS |
| A6 | fixed | Medium | mail-worker/src/service/login-service.js:230 | Credential endpoints no rate limit, user enumeration, fast hash |
| A7 | fixed | Medium | mail-worker/src/api/mcp-api.js:80 | MCP batch/auth-failure rate limits and body limits missing |
| A9 | fixed | Low | mail-worker/src/service/proxy-service.js:45 | Image proxy planted-URL trigger and body oracle |
| A10 | fixed | Low | mail-worker/src/hono/hono.js:8 | Error echo, XFF trust, revoked token config, fixed OAuth state |
| B1 | fixed | High | mail-worker/src/service/account-service.js:50 | Temp mailbox hijack via formal account registration |
| B2 | fixed | Medium | mail-worker/src/service/mcp-service.js:155 | Credentials not revoked on disable/delete (MCP/TG/IMAP/session) |
| B3 | fixed | Medium | mail-worker/src/security/security.js:180 | IMAP token cross-account list via global/allReceive |
| B4 | fixed | Medium | mail-worker/src/service/login-service.js:83 | Plus-address registration interception |
| B5 | fixed | Low | mail-worker/src/service/email-service.js:759 | Reply reference, batch/rate limits, races, false success, oracles |
| B6 | fixed | Medium | mail-worker/src/service/att-service.js:151 | Attachment capability URL and cross-user key reuse |
| C1 | fixed | Critical | mail-worker/src/security/security.js:107 | setting:query prefix collision writes WebDAV and steals password |
| C2 | fixed | High | mail-worker/src/service/user-service.js:313 | Single delegated permission takes over site |
| C3 | fixed | High | mail-worker/src/service/setting-service.js:297 | setting:set mass assignment and cleanup mass delete |
| C4 | fixed | High | mail-worker/src/service/setting-service.js:130 | setting/query plaintext secrets and gateway heartbeat key |
| C5 | fixed | High | mail-worker/src/service/user-service.js:206 | User list exposed password hash and salt |
| C6 | fixed | Medium | mail-worker/src/api/all-email-api.js:6 | all-email:query backend was full-site mail read |
| C7 | fixed | Medium | mail-worker/src/api/imap-api.js:44 | IMAP/temp-mail/recycle bypass permission keys and prefix limits |
| C8 | fixed | Medium | mail-worker/src/service/provider-service.js:367 | Provider/TG test impersonation and webhook origin redirect |
| C9 | fixed | Medium | mail-worker/src/init/init.js:5 | Migration triggered by anonymous request, failure lockout |
| C10 | fixed | Medium | mail-worker/src/security/security.js:14 | Default login-only routes plus prefix matching |
| C11 | fixed | Low | mail-vue/src/views/sys-setting/index.vue:1 | Frontend visibility vs backend mismatch, info exposure |
| D1 | fixed | High | mail-worker/src/service/setting-service.js:130 | Plaintext secret issuance and over-wide masking (see C4) |
| D2 | fixed | High | mail-worker/src/service/setting-service.js:154 | TG webhook secret mask write-back becomes known value |
| D3 | fixed | High | mail-worker/src/service/agg-webhook-service.js:48 | Resend webhook fail-open when unconfigured |
| D4 | fixed | High | mail-worker/src/service/telegram-service.js:82 | Telegram view link permanent bearer |
| D5 | fixed | High | mail-worker/src/service/setting-service.js:49 | System secrets plaintext in D1 and KV cache |
| D6 | fixed | Medium | mail-worker/src/utils/secret-crypto.js:11 | jwt_secret public fallback, one key many uses, no AAD |
| D7 | fixed | Medium | mail-worker/src/service/webdav-service.js:78 | WebDAV host change leaks old password, downgrade, SSRF surface |
| D8 | fixed | Medium | mail-worker/src/service/webhook-service.js:5 | Outbound webhook no SSRF check, full body exfil, delete still forwards |
| D9 | fixed | Medium | mail-worker/src/service/mcp-service.js:322 | MCP/AI prompt-injection framing inconsistent, code unverified |
| D10 | fixed | Medium | mail-worker/src/service/provider-service.js:243 | Third-party errors stored/echoed, aggregation duplicate send |
| D11 | fixed | Low | mail-worker/src/providers/const.js:49 | CRLF headers, PDF decompression limits, secret text inputs |
| E1 | fixed | Low | .gitignore:31 | wrangler.toml tracked and not gitignored (accidental secret push) |
| E2 | fixed | Medium | mail-worker/src/hono/hono.js:8 | CORS wildcard and missing main-site security headers |
| E3 | patch_ready_pending_workflow_scope | Medium | .github/workflows/deploy-cloudflare.yml:3 | GitHub Actions broad permissions and vars fallback for secrets |
| E4 | fixed | Low | mail-vue/src/utils/email-html.js:11 | DOMPurify retained email style fixed/sticky visual deception |
| E5 | fixed | Medium | mail-vue/src/views/sys-setting/provider-setting.vue:157 | Provider dialog double-unwrapped response, configured keys showed unconfigured |

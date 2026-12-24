// Read-only deployment gate. Never log binding values or replace a master key.
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, NAME: name } = process.env;
if (!account || !token || !name) throw new Error('Missing deployment credentials or Worker name');
const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/workers/scripts/${encodeURIComponent(name)}/settings`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30000),
});
if (!response.ok) throw new Error('Cannot verify Worker secret bindings; deployment stopped');
const data = await response.json();
if (!data.success) throw new Error('Cannot verify Worker secret bindings; deployment stopped');
const bindings = data.result?.bindings || [];
for (const [name, alias] of [['jwt_secret', 'CLOUD_MAIL_MASTER_SECRET'], ['password', 'CLOUD_MAIL_BOOTSTRAP_PASSWORD']]) {
  if (!bindings.some(binding => [name, alias].includes(binding.name) && binding.type === 'secret_text')) {
    throw new Error(`${name} must be migrated to a Cloudflare Secret with its existing value before deployment. See docs/security-migration.md.`);
  }
}
console.log('Required secret bindings verified; values were not read into configuration or replaced.');

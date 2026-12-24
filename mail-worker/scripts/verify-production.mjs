// Read-only deployment verification. Return metadata and booleans only.
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, NAME: name, GITHUB_SHA: sha } = process.env;
if (!account || !token || !name || !sha) throw new Error('Missing verification configuration');
const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}`;
const cf = async route => {
  const response = await fetch(base + route, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Deployment verification HTTP ${response.status}`);
  const result = await response.json();
  if (!result.success) throw new Error('Deployment verification rejected');
  return result.result;
};
const settings = await cf(`/workers/scripts/${encodeURIComponent(name)}/settings`);
const bindings = settings.bindings || [];
if (bindings.find(b => b.name === 'release_sha')?.text !== sha) throw new Error('Live Worker does not match the release commit');
for (const [legacy, canonical] of [['jwt_secret', 'CLOUD_MAIL_MASTER_SECRET'], ['password', 'CLOUD_MAIL_BOOTSTRAP_PASSWORD']]) {
  if (bindings.some(b => b.name === legacy && b.type === 'plain_text')) throw new Error(`Legacy plain-text binding ${legacy} still exists`);
  if (!bindings.some(b => [legacy, canonical].includes(b.name) && b.type === 'secret_text')) throw new Error(`Missing deployed Secret for ${legacy}`);
}
const deployments = await cf(`/workers/scripts/${encodeURIComponent(name)}/deployments`);
const active = deployments.deployments?.[0];
if (active?.versions?.length !== 1 || active.versions[0].percentage !== 100) throw new Error('Release is not deployed at 100 percent');
console.log(JSON.stringify({ worker: name, commit: sha, version: active.versions[0].version_id,
  percentage: 100, legacyPlaintextRemoved: true, requiredSecretsPresent: true }));

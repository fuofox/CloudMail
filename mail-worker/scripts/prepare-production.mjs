import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Runs inside the authorized deployment job. Secrets never leave process
// memory except for the authenticated Cloudflare secret upload itself.
export async function prepareProduction({ env = process.env, fetchImpl = fetch, record = () => {}, mask = () => {} } = {}) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, NAME: name } = env;
  if (!account || !token || !name) throw new Error('Missing deployment configuration');
  const accountPath = `/accounts/${encodeURIComponent(account)}`;
  const workerPath = `${accountPath}/workers/scripts/${encodeURIComponent(name)}`;
  const cf = async (route, options = {}) => {
    const response = await fetchImpl('https://api.cloudflare.com/client/v4' + route, {
      ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`Cloudflare preparation request failed (HTTP ${response.status})`);
    const data = await response.json();
    if (!data.success) throw new Error('Cloudflare preparation request was rejected');
    return data.result;
  };
  const settings = await cf(`${workerPath}/settings`);
  const bindings = settings.bindings || [];
  const database = bindings.find(b => b.name === 'db' && b.type === 'd1')?.id;
  if (!database) throw new Error('Existing production D1 binding not found; refusing to create or replace it');
  const deploymentList = await cf(`${workerPath}/deployments`);
  const deployment = deploymentList.deployments?.[0];
  if (deployment?.versions?.length !== 1 || deployment.versions[0].percentage !== 100) {
    throw new Error('Expected one active production version; refusing to alter a split deployment');
  }
  const dbPath = `${accountPath}/d1/database/${encodeURIComponent(database)}`;
  const bookmark = await cf(`${dbPath}/time_travel/bookmark`);
  if (!bookmark?.bookmark) throw new Error('Could not record D1 recovery bookmark');
  const recovery = { worker: name, previousVersion: deployment.versions[0].version_id,
    database, bookmark: bookmark.bookmark, recordedAt: new Date().toISOString() };
  record(recovery); // Recovery metadata only; no mail rows or binding values.

  // Copy readable legacy vars to new secret names. Adding a secret under a
  // name still occupied by a plain var conflicts in Cloudflare. Old code keeps
  // using the legacy names until the code deployment removes those vars.
  const copied = [];
  for (const [legacy, canonical] of [['jwt_secret', 'CLOUD_MAIL_MASTER_SECRET'], ['password', 'CLOUD_MAIL_BOOTSTRAP_PASSWORD']]) {
    const old = bindings.find(b => b.name === legacy);
    const current = bindings.find(b => b.name === canonical);
    if (current && current.type !== 'secret_text') throw new Error(`Unexpected binding type for ${canonical}`);
    if (old?.type === 'plain_text') {
      if (typeof old.text !== 'string' || (legacy === 'jwt_secret' && !old.text)) {
        throw new Error(`Cannot preserve the existing ${legacy} value`);
      }
      mask(old.text);
      await cf(`${workerPath}/secrets`, { method: 'PUT', body: { name: canonical, type: 'secret_text', text: old.text } });
      copied.push(canonical);
    } else if (!current && old?.type !== 'secret_text') {
      throw new Error(`Missing production secret ${legacy}; refusing to invent a replacement`);
    }
  }

  const query = async sql => {
    const result = await cf(`${dbPath}/query`, { method: 'POST', body: { sql } });
    if (!Array.isArray(result) || result.some(r => r.success === false)) throw new Error('D1 schema operation failed');
    return result[0]?.results || [];
  };
  const before = await query('PRAGMA table_info(imap_password)');
  if (!before.length) throw new Error('Production application-password table is missing');
  let schemaAdded = false;
  if (!before.some(column => column.name === 'credential_version')) {
    await query('ALTER TABLE imap_password ADD COLUMN credential_version INTEGER NOT NULL DEFAULT 1');
    schemaAdded = true;
  }
  const after = await query('PRAGMA table_info(imap_password)');
  if (!after.some(column => column.name === 'credential_version')) throw new Error('Credential-version migration was not applied');
  return { ...recovery, copiedSecrets: copied, schemaAdded };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await prepareProduction({ record: data => fs.writeFileSync(
      path.join(process.env.RUNNER_TEMP || '.', 'cloud-mail-rollback.json'), JSON.stringify(data, null, 2), { mode: 0o600 }),
      mask: value => { if (process.env.GITHUB_ACTIONS && value) console.log('::add-mask::' + value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')); } });
    console.log(JSON.stringify(result));
  } catch (error) {
    // Deliberately omit remote bodies, request headers and values from errors.
    console.error(error.message);
    process.exitCode = 1;
  }
}

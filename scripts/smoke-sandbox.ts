/**
 * Live smoke test against Dellivery TMS Sandbox + your deployed Worker eval hooks.
 * Usage:
 *   APP_URL=https://your-worker.workers.dev npx tsx scripts/smoke-sandbox.ts
 */
const TMS_BASE = process.env.TMS_BASE_URL ?? 'https://d2fx6o52qv8n2b.cloudfront.net';
const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:8787';

async function main() {
  // 1. Mint a fresh sandbox tenant key
  const tenantRes = await fetch(`${TMS_BASE}/v1/sandbox/tenants`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `smoke-${Date.now()}` }),
  });
  if (!tenantRes.ok) throw new Error(`Failed to create tenant: ${tenantRes.status}`);
  const tenant = (await tenantRes.json()) as { api_key?: string; key?: string };
  const tmsApiKey = tenant.api_key ?? tenant.key;
  if (!tmsApiKey) throw new Error('No api_key returned from /v1/sandbox/tenants');

  // 2. Create a fresh NDR
  const ndrRes = await fetch(`${TMS_BASE}/v1/sandbox/ndr`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tmsApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      reason_code: 'CUSTOMER_NOT_REACHABLE',
      language: 'en',
      customer_name: 'Smoke Test',
    }),
  });
  if (!ndrRes.ok) throw new Error(`Failed to create sandbox NDR: ${ndrRes.status}`);
  const ndr = (await ndrRes.json()) as { awb: string };
  console.log('Created sandbox NDR:', ndr.awb);

  // 3. Call exact eval hook: POST /api/eval/conversations
  const startRes = await fetch(`${APP_URL}/api/eval/conversations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ awb: ndr.awb, tms_api_key: tmsApiKey }),
  });
  if (!startRes.ok) throw new Error(`Start eval conv failed: ${startRes.status} ${await startRes.text()}`);
  const startData = (await startRes.json()) as { conversation_id: string; messages: Array<{ text: string }> };
  console.log('Opening:', startData.messages[0]?.text);

  // 4. Turn 1: choose tomorrow evening
  const t1 = await fetch(`${APP_URL}/api/eval/conversations/${startData.conversation_id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Sorry I missed the call. Deliver tomorrow evening please' }),
  });
  console.log('Turn 1 reply:', await t1.json());

  // 5. Turn 2: confirm -> synchronous TMS write-back!
  const t2 = await fetch(`${APP_URL}/api/eval/conversations/${startData.conversation_id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Yes, correct' }),
  });
  console.log('Turn 2 reply:', await t2.json());

  // 6. Verify TMS shipment timeline
  const shipRes = await fetch(`${TMS_BASE}/v1/shipments/${ndr.awb}`, {
    headers: { Authorization: `Bearer ${tmsApiKey}` },
  });
  console.log('TMS shipment:', JSON.stringify(await shipRes.json(), null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});


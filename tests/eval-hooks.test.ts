import { describe, it, expect } from 'vitest';
import { evalRoutes } from '../src/worker/routes/eval';
import type { Env } from '../src/worker/env';

describe('Eval hooks gating & validation', () => {
  it('returns 404 when ENABLE_EVAL_HOOKS is not true', async () => {
    const res = await evalRoutes.request(
      '/conversations',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ awb: 'DLV1', tms_api_key: 'k' }),
      },
      { ENABLE_EVAL_HOOKS: 'false' } as unknown as Env
    );
    expect(res.status).toBe(404);
  });

  it('returns 400 for malformed payload when enabled', async () => {
    const res = await evalRoutes.request(
      '/conversations',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ awb: 'DLV1' }),
      },
      { ENABLE_EVAL_HOOKS: 'true' } as unknown as Env
    );
    expect(res.status).toBe(400);
  });
});


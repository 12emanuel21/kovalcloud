import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeReport } from './sessionHealth';
import { isNewerVersion, parseWaVersion, VERSION_REJECTED_STATUS, WaVersionResolver, type WAVersionTuple } from './waVersion';

const BUNDLED: WAVersionTuple = [2, 3000, 1043857760];
const LIVE: WAVersionTuple = [2, 3000, 1057056278];

function resolver(over: Partial<ConstructorParameters<typeof WaVersionResolver>[0]> = {}) {
  const calls = { web: 0, repo: 0 };
  let clock = 0;
  const r = new WaVersionResolver({
    bundled: BUNDLED,
    fetchWaWeb: async () => {
      calls.web += 1;
      return { version: LIVE, isLatest: true };
    },
    fetchBaileysRepo: async () => {
      calls.repo += 1;
      return { version: [2, 3000, 1056491763], isLatest: true };
    },
    now: () => clock,
    ttlMs: 1000,
    ...over,
  });
  return { r, calls, advance: (ms: number) => (clock += ms) };
}

test('parseWaVersion: acepta "2.3000.x" y "2,3000,x"; rechaza basura', () => {
  assert.deepEqual(parseWaVersion('2.3000.1057056278'), LIVE);
  assert.deepEqual(parseWaVersion(' 2,3000,1057056278 '), LIVE);
  assert.equal(parseWaVersion('2.3000'), null);
  assert.equal(parseWaVersion('2.x.1'), null);
  assert.equal(parseWaVersion(''), null);
  assert.equal(parseWaVersion(undefined), null);
});

test('isNewerVersion compara por partes', () => {
  assert.equal(isNewerVersion(LIVE, BUNDLED), true);
  assert.equal(isNewerVersion(BUNDLED, LIVE), false);
  assert.equal(isNewerVersion(LIVE, LIVE), false);
});

test('usa la versión vigente de WhatsApp Web, no la fija de Baileys (causa de la caída por 405)', async () => {
  const { r } = resolver();
  assert.deepEqual(await r.get(), { version: LIVE, source: 'whatsapp-web' });
});

test('la guarda: varias sesiones no consultan cada una, y se renueva al vencer', async () => {
  const { r, calls, advance } = resolver();
  await Promise.all([r.get(), r.get(), r.get()]);
  await r.get();
  assert.equal(calls.web, 1);
  advance(1001);
  await r.get();
  assert.equal(calls.web, 2);
});

test('tras un 405 vuelve a consultar aunque la guardada no haya vencido', async () => {
  const { r, calls } = resolver();
  await r.get();
  r.markRejected();
  await r.get();
  assert.equal(calls.web, 2);
  await r.get();
  assert.equal(calls.web, 2, 'consultada de nuevo, vuelve a quedar guardada');
});

test('si web.whatsapp.com falla usa la del repositorio de Baileys', async () => {
  const { r, calls } = resolver({ fetchWaWeb: async () => Promise.reject(new Error('ETIMEDOUT')) });
  assert.deepEqual(await r.get(), { version: [2, 3000, 1056491763], source: 'baileys-repo' });
  assert.equal(calls.repo, 1);
  const { r: r2 } = resolver({ fetchWaWeb: async () => ({ version: [2, 3000, 0], error: new Error('sin red') }) });
  assert.equal((await r2.get()).source, 'baileys-repo');
});

test('sin red: la última que funcionó y, si nunca hubo, la fija (no lanza)', async () => {
  let online = true;
  const { r, advance } = resolver({
    fetchWaWeb: async () => {
      if (!online) throw new Error('offline');
      return { version: LIVE };
    },
    fetchBaileysRepo: async () => {
      throw new Error('offline');
    },
  });
  await r.get();
  online = false;
  advance(5000);
  assert.deepEqual((await r.get()).version, LIVE);

  const { r: never } = resolver({
    fetchWaWeb: async () => {
      throw new Error('offline');
    },
    fetchBaileysRepo: async () => {
      throw new Error('offline');
    },
  });
  assert.deepEqual(await never.get(), { version: BUNDLED, source: 'bundled' });
});

test('nunca baja a una versión más vieja que la fija ni acepta respuestas mal formadas', async () => {
  const { r } = resolver({ fetchWaWeb: async () => ({ version: [2, 2400, 1] }) });
  assert.deepEqual(await r.get(), { version: BUNDLED, source: 'bundled' });
  const { r: bad } = resolver({ fetchWaWeb: async () => ({ version: [2, 3000] }) });
  assert.equal((await bad.get()).source, 'baileys-repo');
});

test('WA_WEB_VERSION fija la versión a mano (sin consultar)', async () => {
  const { r, calls } = resolver({ envVersion: '2.3000.1060000000' });
  assert.deepEqual(await r.get(), { version: [2, 3000, 1060000000], source: 'env' });
  assert.equal(calls.web, 0);
  const { r: invalid } = resolver({ envVersion: 'latest' });
  assert.equal((await invalid.get()).source, 'whatsapp-web');
});

test('radar: un 405 aislado no alerta; si persiste tras refrescar la versión, caída crítica con su código', () => {
  const ctx = { isPaired: true, permanent: false };
  assert.equal(closeReport(VERSION_REJECTED_STATUS, { ...ctx, reconnectAttempts: 1 }), null);
  const report = closeReport(VERSION_REJECTED_STATUS, { ...ctx, reconnectAttempts: 2 });
  assert.equal(report?.state, 'DISCONNECTED');
  assert.equal(report?.code, 'WA_VERSION_REJECTED');
  assert.equal(report?.statusCode, 405);
  // Sin vincular (intentando sacar el QR): tampoco se confunde con "QR caducado"
  assert.equal(closeReport(VERSION_REJECTED_STATUS, { isPaired: false, permanent: false, reconnectAttempts: 2 })?.code, 'WA_VERSION_REJECTED');
});

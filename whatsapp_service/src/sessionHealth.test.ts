import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DisconnectReason } from '@whiskeysockets/baileys';
import { CONNECTED_REPORT, QR_REQUIRED_REPORT, RECONNECTING_REPORT_AFTER, SessionReportDeduper, closeReport } from './sessionHealth';

const paired = { isPaired: true, permanent: false, reconnectAttempts: 1 };

test('logged out (401): desconectada y hay que escanear el QR', () => {
  assert.deepEqual(closeReport(DisconnectReason.loggedOut, { ...paired, permanent: true }), {
    state: 'DISCONNECTED',
    code: 'SESSION_DISCONNECTED',
    statusCode: 401,
    reason: 'Sesión cerrada desde el teléfono (logged out): hay que escanear el QR de nuevo',
  });
});

test('bloqueo (403) y sesión abierta en otro lado (440): desconectada con su código', () => {
  assert.equal(closeReport(DisconnectReason.forbidden, { ...paired, permanent: true })?.code, 'SESSION_BLOCKED');
  assert.equal(closeReport(DisconnectReason.connectionReplaced, { ...paired, permanent: true })?.code, 'SESSION_REPLACED');
});

test('QR caducado sin escanear: QR pendiente; restartRequired tras escanear no alerta', () => {
  assert.equal(closeReport(DisconnectReason.timedOut, { isPaired: false, permanent: false, reconnectAttempts: 1 })?.state, 'QR_REQUIRED');
  assert.equal(closeReport(DisconnectReason.restartRequired, { isPaired: false, permanent: false, reconnectAttempts: 1 }), null);
});

test('cortes con reintento: solo alertan tras varios intentos seguidos', () => {
  for (let attempt = 1; attempt < RECONNECTING_REPORT_AFTER; attempt++) {
    assert.equal(closeReport(DisconnectReason.connectionLost, { ...paired, reconnectAttempts: attempt }), null);
  }
  assert.deepEqual(closeReport(DisconnectReason.connectionLost, { ...paired, reconnectAttempts: RECONNECTING_REPORT_AFTER }), {
    state: 'RECONNECTING',
    code: 'CONNECTION_UNSTABLE',
    statusCode: DisconnectReason.connectionLost,
    reason: `${RECONNECTING_REPORT_AFTER} reintentos seguidos sin conectar`,
  });
});

test('no repite el mismo estado (cada QR nuevo); conectar de nuevo sí se reporta', () => {
  const deduper = new SessionReportDeduper();
  assert.equal(deduper.shouldReport('r1', QR_REQUIRED_REPORT), true);
  assert.equal(deduper.shouldReport('r1', QR_REQUIRED_REPORT), false);
  assert.equal(deduper.shouldReport('r2', QR_REQUIRED_REPORT), true);
  assert.equal(deduper.shouldReport('r1', CONNECTED_REPORT), true);
  assert.equal(deduper.shouldReport('r1', CONNECTED_REPORT), false);
  assert.equal(deduper.shouldReport('r1', { state: 'DISCONNECTED', code: 'SESSION_DISCONNECTED' }), true);
  assert.equal(deduper.shouldReport('r1', CONNECTED_REPORT), true);
});

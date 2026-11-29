import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { learnFromOnWhatsApp, LidStore, senderIdFor, type IncomingKey } from './lidResolver';

/**
 * El bot le escribe primero al domiciliario (ficha del pedido y consulta de encuesta). Si después él
 * responde "SÍ" desde su LID sin que WhatsApp comparta el número, el backend igual debe recibir su
 * número (así reconoce que es un domiciliario registrado y no un cliente).
 */
const tempStore = () => new LidStore(fs.mkdtempSync(path.join(os.tmpdir(), 'koval-driver-lid-')));
const key = (remoteJid: string) => ({ remoteJid, fromMe: false, id: 'm1' }) as IncomingKey;

test('el LID aprendido de onWhatsApp resuelve la respuesta del domiciliario a su número', () => {
  const store = tempStore();
  // Sin aprenderlo, su respuesta llega como "lid:<id>"
  assert.equal(senderIdFor(key('99887766554433@lid'), tempStore()), 'lid:99887766554433');

  const learned = learnFromOnWhatsApp([{ jid: '573109998877@s.whatsapp.net', exists: true, lid: '99887766554433@lid' }], store);
  assert.equal(learned, 1);
  assert.equal(senderIdFor(key('99887766554433@lid'), store), '573109998877');
  // Las respuestas del bot al número siguen yendo a su chat
  assert.equal(store.replyJidFor('573109998877'), '99887766554433@lid');
});

test('onWhatsApp: LID sin sufijo, resultados sin LID, inexistentes o basura no rompen nada', () => {
  const store = tempStore();
  assert.equal(learnFromOnWhatsApp([{ jid: '573001112233@s.whatsapp.net', exists: true, lid: '1122334455' }], store), 1);
  assert.equal(store.phoneForLid('1122334455@lid'), '573001112233');
  assert.equal(learnFromOnWhatsApp([{ jid: '573004445566@s.whatsapp.net', exists: true }], store), 0);
  assert.equal(learnFromOnWhatsApp([{ jid: '573004445566@s.whatsapp.net', exists: false, lid: '55@lid' }], store), 0);
  assert.equal(learnFromOnWhatsApp(undefined, store), 0);
  assert.equal(learnFromOnWhatsApp([null, 'x', { jid: 1, lid: 2 }], store), 0);
  // Repetido: no cuenta como nuevo
  assert.equal(learnFromOnWhatsApp([{ jid: '573001112233@s.whatsapp.net', exists: true, lid: '1122334455@lid' }], store), 0);
});

test('la consulta del LID se hace una sola vez por número y nunca si ya se conoce', () => {
  const store = tempStore();
  assert.equal(store.shouldLookupLid('573109998877'), true);
  assert.equal(store.shouldLookupLid('573109998877'), false);
  learnFromOnWhatsApp([{ jid: '573001112233@s.whatsapp.net', exists: true, lid: '77@lid' }], store);
  assert.equal(store.hasLidForPhone('573001112233'), true);
  assert.equal(store.shouldLookupLid('573001112233'), false);
  // Basura (LID o texto) no se consulta
  assert.equal(store.shouldLookupLid('lid:123'), false);
  assert.equal(store.shouldLookupLid('12'), false);
});

import makeWASocket, {
  DEFAULT_CONNECTION_CONFIG,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  normalizeMessageContent,
  useMultiFileAuthState,
  WAMessage,
  WASocket,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { IncomingMedia, notifySessionNumber, notifySessionStatus, sendToNestjs, uploadMediaToNestjs } from './nestjsBridge';
import { CONNECTED_REPORT, QR_REQUIRED_REPORT, SessionReportDeduper, closeReport, type SessionReport } from './sessionHealth';
import { isDirectChatJid, isLidJid, learnFromOnWhatsApp, LID_PREFIX, LidStore, senderIdFor, type IncomingKey } from './lidResolver';
import { isPermanentDisconnect, isStaleMessage, MAX_MESSAGE_AGE_MS, reconnectDelayMs, shouldRetryUnpaired } from './connectionPolicy';
import { formatVersion, VERSION_REJECTED_STATUS, WaVersionResolver, type WAVersionTuple } from './waVersion';

dotenv.config();

const AUTH_FOLDER = process.env.AUTH_FOLDER || 'auth_info_baileys';
const AUTH_ROOT = path.resolve(process.cwd(), AUTH_FOLDER);

export type ConnectionStatus = 'DISCONNECTED' | 'CONNECTING' | 'QR_READY' | 'CONNECTED';

/**
 * Una sesión de WhatsApp Web por restaurante (multi-tenant).
 * Las credenciales de cada una viven en AUTH_FOLDER/<restaurantId>/.
 */
interface Session {
  restaurantId: string;
  sock: WASocket | null;
  status: ConnectionStatus;
  qr: string | null;
  user: { id?: string; name?: string } | null;
  // WhatsApp puede identificar contactos por LID (@lid) en vez de por número (@s.whatsapp.net):
  // número real de cada LID y JID con el que responder a lo que el backend envía
  lids: LidStore;
  // Reconexión con backoff exponencial: intentos seguidos sin llegar a "open" y el reintento en espera
  reconnectAttempts: number;
  reconnectTimer: NodeJS.Timeout | null;
}

function clearReconnectTimer(session: Session | undefined) {
  if (session?.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
}

const sessions = new Map<string, Session>();

// Versión de WhatsApp Web en vivo (la fija de Baileys caduca y WhatsApp la rechaza con 405 sin dar QR)
const waVersion = new WaVersionResolver({
  bundled: DEFAULT_CONNECTION_CONFIG.version as WAVersionTuple,
  fetchWaWeb: () => fetchLatestWaWebVersion({ timeout: 10_000 }),
  fetchBaileysRepo: () => fetchLatestBaileysVersion({ timeout: 10_000 }),
  envVersion: process.env.WA_WEB_VERSION,
  log: (msg) => console.log(`[WhatsApp] ${msg}`),
});

/** Mismo tope que el backend (MAX_CHAT_MEDIA_BYTES): más grande no se descarga */
const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
const mediaLogger = pino({ level: 'silent' });

/**
 * Adjunto de un mensaje entrante (foto, comprobante, PDF, nota de voz). Las fotos, documentos y
 * audios se descargan y se suben al backend, que los guarda para el Inbox; video y stickers solo
 * se anuncian (el backend los anota como no soportados).
 */
async function extractIncomingMedia(sock: WASocket, restaurantId: string, msg: WAMessage): Promise<IncomingMedia | null> {
  const content = normalizeMessageContent(msg.message);
  const document = content?.documentMessage ?? content?.documentWithCaptionMessage?.message?.documentMessage;
  const source = content?.imageMessage
    ? { type: 'image' as const, media: content.imageMessage }
    : document
      ? { type: 'document' as const, media: document }
      : content?.audioMessage
        ? { type: 'audio' as const, media: content.audioMessage }
        : content?.videoMessage
          ? { type: 'video' as const, media: content.videoMessage }
          : content?.stickerMessage
            ? { type: 'sticker' as const, media: content.stickerMessage }
            : null;
  if (!source) return null;

  const mimetype = source.media.mimetype || undefined;
  const filename = 'fileName' in source.media ? source.media.fileName || undefined : undefined;
  const size = Number(source.media.fileLength ?? 0);
  if (source.type === 'video' || source.type === 'sticker' || size > MAX_MEDIA_BYTES) {
    return { type: source.type, mimetype, filename };
  }

  try {
    const buffer = await downloadMediaMessage(
      msg,
      'buffer',
      {},
      { logger: mediaLogger, reuploadRequest: sock.updateMediaMessage },
    );
    const id = await uploadMediaToNestjs(restaurantId, buffer, mimetype, filename);
    return { type: source.type, id: id ?? undefined, mimetype, filename };
  } catch (err: any) {
    console.error(`[${restaurantId}] No se pudo descargar el adjunto (${source.type}): ${err?.message || err}`);
    return { type: source.type, mimetype, filename };
  }
}

// El restaurantId se usa como nombre de carpeta: solo caracteres seguros (UUID, slug)
const RESTAURANT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidRestaurantId(restaurantId: string): boolean {
  return RESTAURANT_ID_PATTERN.test(restaurantId);
}

/** Número de la SIM vinculada a partir del JID propio: "573001234567:12@s.whatsapp.net" -> "573001234567" */
export function phoneFromJid(jid: string | undefined): string | null {
  const digits = (jid ?? '').split('@')[0].split(':')[0].replace(/\D/g, '');
  return /^\d{10,15}$/.test(digits) ? digits : null;
}

const authPathFor = (restaurantId: string) => path.join(AUTH_ROOT, restaurantId);

export function getSessionInfo(restaurantId: string) {
  const session = sessions.get(restaurantId);
  return {
    status: session?.status ?? ('DISCONNECTED' as ConnectionStatus),
    qr: session?.qr ?? null,
    user: session?.user ?? null,
  };
}

/** Estado de cada sesión hacia el backend (Radar del SuperAdmin), sin repetir el mismo estado */
const statusReports = new SessionReportDeduper();
function reportStatus(restaurantId: string, report: SessionReport | null) {
  if (report && statusReports.shouldReport(restaurantId, report)) void notifySessionStatus(restaurantId, report);
}

export function listSessions() {
  return [...sessions.values()].map((s) => ({ restaurantId: s.restaurantId, status: s.status }));
}

/**
 * Inicia (o reutiliza) la sesión de WhatsApp de un restaurante
 */
export async function connectToWhatsApp(restaurantId: string): Promise<Session> {
  if (!isValidRestaurantId(restaurantId)) {
    throw new Error('restaurantId inválido');
  }

  const existing = sessions.get(restaurantId);
  if (existing && existing.status !== 'DISCONNECTED') {
    return existing;
  }

  const session: Session = existing ?? {
    restaurantId,
    sock: null,
    status: 'DISCONNECTED',
    qr: null,
    user: null,
    lids: new LidStore(authPathFor(restaurantId)),
    reconnectAttempts: 0,
    reconnectTimer: null,
  };
  // Una conexión pedida desde el Dashboard reemplaza el reintento automático en espera
  clearReconnectTimer(session);
  session.status = 'CONNECTING';
  sessions.set(restaurantId, session);

  const authPath = authPathFor(restaurantId);
  const { state, saveCreds } = await useMultiFileAuthState(authPath);
  const { version } = await waVersion.get();
  // Cerrada (logout) o reemplazada mientras se leían las credenciales o la versión: no se abre un socket
  // huérfano (seguiría respondiendo con credenciales borradas y duplicaría las respuestas)
  if (sessions.get(restaurantId) !== session) {
    session.status = 'DISCONNECTED';
    return session;
  }

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['KobePOS', 'Chrome', '1.0.0'],
    syncFullHistory: false,
  });
  session.sock = sock;
  const tag = `[${restaurantId}]`;

  // Guardar credenciales ante cambios
  sock.ev.on('creds.update', saveCreds);

  // Manejador de actualizaciones de conexión
  sock.ev.on('connection.update', (update) => {
    // Un socket reemplazado (logout/reconexión) no debe pisar el estado del actual
    if (session.sock !== sock) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      session.qr = qr;
      session.status = 'QR_READY';
      reportStatus(restaurantId, QR_REQUIRED_REPORT);
      console.log(`\n📱 ${tag} Nuevo código QR generado (visible en el Dashboard > WhatsApp):`);
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'close') {
      session.qr = null;
      session.user = null;
      session.status = 'DISCONNECTED';

      const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output?.statusCode;
      // 405: WhatsApp rechazó la versión del cliente. La próxima conexión consulta la versión vigente
      const versionRejected = statusCode === VERSION_REJECTED_STATUS;
      if (versionRejected) {
        waVersion.markRejected();
        console.log(`⚠️ ${tag} WhatsApp rechazó la versión del cliente (${formatVersion(version)}): se consultará la vigente`);
      }
      // Radar del SuperAdmin: caída, QR pendiente o conexión inestable (los cortes cortos no alertan)
      reportStatus(
        restaurantId,
        closeReport(statusCode, {
          isPaired: Boolean(state.creds.me),
          permanent: isPermanentDisconnect(statusCode),
          reconnectAttempts: session.reconnectAttempts + 1,
        }),
      );

      if (statusCode === DisconnectReason.loggedOut) {
        clearReconnectTimer(session);
        console.log(`🚫 ${tag} Sesión cerrada (Logged Out). Limpiando credenciales...`);
        session.sock = null;
        sessions.delete(restaurantId);
        removeAuthFolder(restaurantId);
        // Desvinculada desde el teléfono: la carta vuelve al teléfono del local
        void notifySessionNumber(restaurantId, null);
        return;
      }

      // Sin vincular (QR caducado sin escanear): no se reintenta para no dejar
      // sockets ociosos; el dueño genera uno nuevo desde el Dashboard.
      // restartRequired llega justo después de escanear el QR y sí debe reconectar.
      // Un 405 no es un QR caducado (WhatsApp ni lo entregó): se reintenta con la versión vigente, con tope
      const isPaired = Boolean(state.creds.me);
      if (!isPaired && !shouldRetryUnpaired(statusCode, session.reconnectAttempts)) {
        console.log(
          versionRejected
            ? `🛑 ${tag} WhatsApp sigue rechazando la versión (405) tras ${session.reconnectAttempts} reintentos: sin QR. Revisa WA_WEB_VERSION / Baileys.`
            : `⌛ ${tag} QR sin escanear (${statusCode}). Sesión detenida hasta que se solicite de nuevo.`,
        );
        session.sock = null;
        session.reconnectAttempts = 0;
        return;
      }

      // Bloqueo (403) o sesión abierta en otro lado (440): reintentar en bucle no sirve y empeora
      // el bloqueo. Las credenciales se conservan; el dueño reconecta desde el Dashboard.
      if (isPermanentDisconnect(statusCode)) {
        clearReconnectTimer(session);
        session.sock = null;
        session.reconnectAttempts = 0;
        console.log(`🛑 ${tag} Conexión cerrada (${statusCode}): no se reintenta automáticamente. Reconecta desde el Dashboard.`);
        return;
      }

      // Backoff exponencial: 3 s, 6 s, 12 s... hasta 60 s (WhatsApp caído no recibe una ráfaga de sockets)
      const delay = reconnectDelayMs(session.reconnectAttempts);
      session.reconnectAttempts += 1;
      console.log(`❌ ${tag} Conexión cerrada (${statusCode}). Reintento ${session.reconnectAttempts} en ${delay / 1000}s...`);
      session.sock = null;
      clearReconnectTimer(session);
      session.reconnectTimer = setTimeout(() => {
        session.reconnectTimer = null;
        connectToWhatsApp(restaurantId).catch((e) => console.error(`${tag} Error reconectando:`, e));
      }, delay);
    } else if (connection === 'open') {
      session.reconnectAttempts = 0;
      session.qr = null;
      session.status = 'CONNECTED';
      // Reconectada: el backend resuelve las alertas abiertas de este restaurante
      reportStatus(restaurantId, CONNECTED_REPORT);
      session.user = sock.user || null;
      console.log(`✅ ${tag} Conexión a WhatsApp establecida: ${sock.user?.name || sock.user?.id || 'Bot KobePOS'}`);
      // El backend guarda el número real de la SIM: la carta pública dirige pedidos y chats a esta línea
      const phoneNumber = phoneFromJid(sock.user?.id);
      if (phoneNumber) void notifySessionNumber(restaurantId, phoneNumber);
    }
  });

  // Pares LID <-> número que comparte WhatsApp (contactos y chats que revelan el número)
  sock.ev.on('contacts.upsert', (contacts) => {
    for (const c of contacts) session.lids.learn(isLidJid(c.id) ? c.id : c.lid, c.jid ?? (isLidJid(c.id) ? undefined : c.id));
  });
  sock.ev.on('contacts.update', (contacts) => {
    for (const c of contacts) session.lids.learn(isLidJid(c.id) ? c.id : c.lid, c.jid ?? (isLidJid(c.id) ? undefined : c.id));
  });
  sock.ev.on('chats.phoneNumberShare', ({ lid, jid }) => session.lids.learn(lid, jid));

  // Manejador de mensajes entrantes
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // Solo el socket vigente responde (uno que se está cerrando no duplica respuestas)
    if (type !== 'notify' || session.sock !== sock) return;

    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;
      const remoteJid = msg.key.remoteJid;
      // Solo chats 1 a 1 con clientes: fuera grupos (@g.us), estados/difusión (@broadcast) y canales (@newsletter)
      if (!isDirectChatJid(remoteJid)) continue;
      // Pendientes de hace más de 10 min (llegan juntos tras una reconexión): no se responden en ráfaga
      if (isStaleMessage(msg.messageTimestamp)) {
        console.log(`⏭️ ${tag} Mensaje de ${remoteJid} con más de ${MAX_MESSAGE_AGE_MS / 60000} min de antigüedad: no se responde`);
        continue;
      }

      const content = normalizeMessageContent(msg.message);
      const messageText =
        content?.conversation ||
        content?.extendedTextMessage?.text ||
        content?.imageMessage?.caption ||
        content?.videoMessage?.caption ||
        content?.documentMessage?.caption ||
        content?.documentWithCaptionMessage?.message?.documentMessage?.caption ||
        '';
      // Pin de ubicación (fija o en tiempo real): se reenvía como el type "location" de Meta
      const pin = content?.locationMessage ?? content?.liveLocationMessage;
      const location =
        pin && Number.isFinite(Number(pin.degreesLatitude)) && Number.isFinite(Number(pin.degreesLongitude))
          ? {
              latitude: Number(pin.degreesLatitude),
              longitude: Number(pin.degreesLongitude),
              name: (content?.locationMessage?.name as string | undefined) || undefined,
              address: (content?.locationMessage?.address as string | undefined) || undefined,
            }
          : null;
      const hasMedia = Boolean(
        content?.imageMessage ||
          content?.documentMessage ||
          content?.documentWithCaptionMessage ||
          content?.audioMessage ||
          content?.videoMessage ||
          content?.stickerMessage,
      );

      // Antes se descartaba todo lo que no traía texto (fotos sin texto, comprobantes, notas de voz)
      if (!messageText.trim() && !hasMedia && !location) continue;

      // Número real del cliente; "lid:<id>" si WhatsApp no lo comparte (nunca los dígitos del LID
      // como si fueran un teléfono)
      const senderId = senderIdFor(msg.key as IncomingKey, session.lids);
      if (!senderId) continue;
      const pushName = msg.pushName || 'Cliente WhatsApp';

      console.log(
        `📩 ${tag} Mensaje recibido de ${pushName} (${senderId}): ${location ? `📍 (${location.latitude}, ${location.longitude})` : `"${messageText}"`}`,
      );

      try {
        await sock.sendPresenceUpdate('composing', remoteJid);

        const messageId = msg.key.id || `baileys_${Date.now()}`;
        const media = hasMedia ? await extractIncomingMedia(sock, restaurantId, msg) : null;
        // Reenvío al adaptador de NestJS emulando Meta Cloud API
        await sendToNestjs(restaurantId, senderId, messageText, messageId, pushName, media, location);

        await sock.sendPresenceUpdate('paused', remoteJid);
      } catch (err) {
        console.error(`${tag} Error procesando mensaje para ${remoteJid}:`, err);
      }
    }
  });

  return session;
}

function removeAuthFolder(restaurantId: string) {
  const authPath = authPathFor(restaurantId);
  try {
    if (fs.existsSync(authPath)) {
      fs.rmSync(authPath, { recursive: true, force: true });
    }
  } catch (e) {
    console.warn(`[${restaurantId}] Error eliminando credenciales:`, e);
  }
}

/**
 * Cierra la sesión de WhatsApp de un restaurante, limpia sus credenciales
 * y arranca una nueva para que pueda escanear otro QR
 */
export async function logoutWhatsApp(restaurantId: string): Promise<void> {
  console.log(`🔄 [${restaurantId}] Cerrando sesión de WhatsApp solicitada...`);
  const session = sessions.get(restaurantId);
  const sock = session?.sock;
  clearReconnectTimer(session);
  if (session) session.sock = null;
  sessions.delete(restaurantId);

  if (sock) {
    try {
      await sock.logout();
    } catch {
      sock.end(undefined);
    }
  }

  removeAuthFolder(restaurantId);
  // También cancela cualquier reintento pendiente que reportara la SIM anterior
  void notifySessionNumber(restaurantId, null);

  setTimeout(() => {
    connectToWhatsApp(restaurantId).catch((e) => console.error(`[${restaurantId}] Error reconectando:`, e));
  }, 1000);
}

/**
 * Al arrancar, reabre las sesiones ya vinculadas (carpetas con creds.json)
 */
export async function restoreSessions(): Promise<void> {
  if (!fs.existsSync(AUTH_ROOT)) return;

  const restaurantIds = fs
    .readdirSync(AUTH_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && isValidRestaurantId(d.name))
    .filter((d) => fs.existsSync(path.join(AUTH_ROOT, d.name, 'creds.json')))
    .map((d) => d.name);

  console.log(`📡 Restaurando ${restaurantIds.length} sesión(es) de WhatsApp...`);
  for (const restaurantId of restaurantIds) {
    try {
      await connectToWhatsApp(restaurantId);
    } catch (e) {
      console.error(`[${restaurantId}] Error restaurando sesión:`, e);
    }
  }
}

/**
 * Enviar mensaje saliente programático a un número o JID
 */
export interface DocumentPayload {
  buffer: Buffer;
  filename: string;
  mimetype: string;
}

export async function sendWhatsAppMessage(
  restaurantId: string,
  target: string,
  text: string,
  document?: DocumentPayload,
) {
  const session = sessions.get(restaurantId);
  if (!session?.sock || session.status !== 'CONNECTED') {
    throw new Error('El WhatsApp de este restaurante no está conectado actualmente.');
  }
  const { sock, lids } = session;

  // Número o LID del cliente -> el chat donde escribió (los LID se responden en su chat @lid)
  const jid = target.includes('@') ? target : lids.replyJidFor(target);

  // Número al que el bot escribe primero (ej. el domiciliario al despachar): se consulta su LID una vez,
  // para reconocer su respuesta por número aunque WhatsApp la entregue desde el LID. No bloquea el envío.
  const targetDigits = target.replace(/\D/g, '');
  if (!target.includes('@') && !target.startsWith(LID_PREFIX) && jid.endsWith('@s.whatsapp.net') && lids.shouldLookupLid(targetDigits)) {
    void sock
      .onWhatsApp(jid)
      .then((results) => learnFromOnWhatsApp(results, lids))
      .catch((e) => console.warn(`⚠️ [${restaurantId}] No se pudo consultar el LID de ${targetDigits}:`, e?.message || e));
  }

  if (document) {
    console.log(`📎 [${restaurantId}] Enviando documento a [${jid}]: ${document.filename} (${document.buffer.length} bytes)`);
    return await sock.sendMessage(jid, {
      document: document.buffer,
      fileName: document.filename,
      mimetype: document.mimetype,
      caption: text || undefined,
    });
  }

  console.log(`📤 [${restaurantId}] Enviando mensaje a [${jid}]: "${text.replace(/\n/g, ' ')}"`);
  return await sock.sendMessage(jid, { text });
}

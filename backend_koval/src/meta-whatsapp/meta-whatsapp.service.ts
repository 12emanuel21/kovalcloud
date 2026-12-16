import * as fs from 'fs';
import * as path from 'path';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { SystemHealthService } from '../health/system-health.service';
import { PrismaService } from '../prisma/prisma.service';
import { syncWhatsAppBotNumber } from '../restaurants/whatsapp-bot-number';
import { AiService, dayPartOf, type OrderIntent } from '../ai/ai.service';
import { initialDeliveryFee } from '../orders/delivery-fee';
import { isLidContact, normalizeColombianPhone } from '../orders/phone';
import { OrdersGateway } from '../orders/orders.gateway';
import { OrderStatus } from '@prisma/client';
import { MetaWebhookPayloadDto } from './dto/webhook-payload.dto';
import { internalApiHeaders } from '../config/secrets';
import { buildClosedMessage, isRestaurantClosed } from '../restaurants/business-hours';
import {
  CHAT_ROLE_AGENT,
  CHAT_ROLE_MODEL,
  CHAT_ROLE_SYSTEM,
  CHAT_ROLE_USER,
  RESET_CONTEXT_MARKER,
} from '../chats/chat-history';
import { BOT_PAUSED_MARKER, attentionMarker, getHandoverState } from '../chats/handover';
import { buildIncomingMessageAlert } from '../chats/incoming-message-alert';
import {
  COMPLAINT_ESCALATION_REASON,
  TOXIC_CLOSE_REPLY,
  TOXIC_ESCALATION_REASON,
  extractPauseAndAlert,
} from './escalation';
import { ChatQueue } from './chat-queue';
import { CustomersService, PRIVACY_NOTICE, withPrivacyNotice } from '../customers/customers.service';
import { activeBranchesOf, matchBranchByName, resolveOrderBranchId } from '../branches/branch-routing';
import { buildBranchQuestion, withBranchList } from './branch-choice';
import { withAiUsageContext } from '../ai/ai-usage-context';
import { RESERVATIONS_DISABLED_REPLY, handleBotReservation, todayLabel } from '../reservations/bot-reservations';
import { resolveReservationMode } from '../reservations/reservation-engine';
import { buildCategoryMenuMessage, categoryFollowUp, findCategoryItems } from './category-menu';
import { loadActivePromotions, promotionSessionStart, promotionToOffer } from '../promotions/promotion-engine';
import { activeCompareAtPrice } from '../menu-items/menu-item-offer';
import { resolveRecommendationMode } from '../restaurants/recommendation-mode';
import { isSoldOutToday, reserveStock, stockAlertsOf, type StockLevel } from '../menu-items/stock';
import { buildOutOfStockReply, lineShortages, outOfStockItemsOf, stockTag } from './stock-replies';
import type { Prisma } from '@prisma/client';
import { CHAT_SESSION_TTL_MS, activeSessionHistory } from './chat-session';
import { hasFeature, resolveFeatures } from '../plans/plan-features';
import { handleDriverSurveyReply, parseDriverSurveyReply, type DriverSurveyReply } from '../feedback/feedback-flow';
import { isHttpUrl, menuLinkReply, menuWebUrl, reserveWebUrl, withMenuLink } from './menu-link';
import { buildQuickReply, detectQuickIntent, hasPendingConfirmation } from './quick-replies';
import {
  BAILEYS_MEDIA_PREFIX,
  MENU_PDF_MEDIA,
  chatMediaMime,
  chatMediaPath,
  describeChatMedia,
  readChatMedia,
  storeChatMedia,
  type ChatMediaKind,
  type StoredChatMedia,
} from '../chats/chat-media';
import { businessDayStart, dailyNumberOf, formatDailyNumber } from '../orders/daily-number';
import {
  ADD_ON_STATUSES,
  ADD_ON_WINDOW_MS,
  buildAddOnConfirmationMessage,
  buildAddOnLockedNotice,
  ADD_ON_LOCKED_MARKER,
  buildAddOnRegisteredMessage,
  buildConfirmationMessage,
  formatSharedLocation,
  latestSharedLocation,
  parseSharedLocation,
  buildOrderStatusMessage,
  buildWebOrderReceivedMessage,
  buildWebOrderConflictMessage,
  nameFromWebOrderMessage,
  parseWebOrderReference,
  type WebOrderReference,
  type OrderLine,
  buildPaymentInstructions,
  buildOrderLines,
  buildOrderNotes,
  buildRegisteredMessage,
  hasRequiredData,
  needsPaymentMethod,
  orderTotal,
  toPrismaOrderType,
  isReservation,
  toOrderPaymentMethod,
  withPaymentMethodQuestion,
} from './order-flow';
import {
  applyConfirmedSummary,
  claimsRegistered,
  fillFromDraft,
  isOrderClosing,
  isPlainAffirmative,
  lastBotMessage,
  missingOrderDataReply,
  needsMissingDataReply,
  OrderDraftMemory,
} from './order-draft';

/**
 * Endpoint de envío de la sesión Baileys de un restaurante (multi-tenant).
 * WHATSAPP_SERVICE_URL apunta a ".../send"; la sesión se elige por restaurantId.
 */
/** Enmascara un teléfono para logs: solo los últimos 4 dígitos */
function maskPhone(value: unknown): string {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length > 4 ? `***${digits.slice(-4)}` : '***';
}

function baileysSendUrl(restaurantId: string): string {
  const base = (process.env.WHATSAPP_SERVICE_URL || 'http://whatsapp_baileys:5000/send').replace(/\/send\/?$/, '');
  return `${base}/sessions/${encodeURIComponent(restaurantId)}/send`;
}

/** Texto de un mensaje entrante sin transcribir audio (texto, captions, botones o ubicación) */
function extractPlainText(msg: any): string {
  // Pin de ubicación (Meta: type "location"; Baileys lo reenvía igual): texto legible con coordenadas
  const lat = Number(msg?.location?.latitude);
  const lng = Number(msg?.location?.longitude);
  if (msg?.location && Number.isFinite(lat) && Number.isFinite(lng)) return formatSharedLocation(lat, lng);
  return (
    msg?.text?.body ||
    msg?.image?.caption ||
    msg?.video?.caption ||
    msg?.document?.caption ||
    msg?.interactive?.button_reply?.title ||
    msg?.interactive?.list_reply?.title ||
    msg?.button?.text ||
    ''
  ).trim();
}

/** Ventana para evitar pedidos duplicados si el cliente confirma dos veces */
const DUPLICATE_ORDER_WINDOW_MS = 10 * 60 * 1000;

/** Una imagen o PDF llegada hasta 12 h después de un pedido sin pagar se toma como su comprobante */
const PAYMENT_PROOF_WINDOW_MS = 12 * 60 * 60 * 1000;

/** Tipos de mensaje de WhatsApp que traen archivo (Meta Cloud API y el puente de Baileys) */
const MEDIA_MESSAGE_TYPES = ['image', 'document', 'audio', 'video', 'sticker'] as const;


/** Adjunto de un mensaje entrante: guardado (o no soportado) y, si se descargó, su contenido */
interface IncomingMedia {
  kind: ChatMediaKind | 'unsupported';
  stored: StoredChatMedia | null;
  buffer: Buffer | null;
}

type ChatEntry = {
  role: string;
  message: string;
  mediaType?: string | null;
  mediaUrl?: string | null;
  mediaName?: string | null;
  mediaMime?: string | null;
};

/** Campos de adjunto de ChatHistory para un archivo guardado */
const mediaFields = (stored: StoredChatMedia | null | undefined) =>
  stored ? { mediaType: stored.kind, mediaUrl: stored.file, mediaName: stored.name, mediaMime: stored.mime } : {};

export const PAYMENT_PROOF_ACK = (dailyNumber: number) =>
  `🧾 ¡Recibimos tu comprobante del pedido ${formatDailyNumber(dailyNumber)}! Ya lo estamos validando 🙌`;
export const IMAGE_RECEIVED_REPLY =
  '📷 ¡Recibimos tu archivo! Si es el comprobante de pago, envíalo después de confirmar tu pedido. ¿En qué más te ayudamos?';

/** Si la IA falla del todo: el cliente recibe respuesta y el contexto sigue en el historial */
export const AI_FALLBACK_REPLY =
  'Disculpa, tuve un inconveniente procesando tu mensaje. ¿Me lo repites, por favor? Sigo con tu pedido donde íbamos.';

/** Reclamo: se pausa el bot y se avisa que lo atiende una persona */
export const COMPLAINT_HANDOVER_REPLY =
  'Lamento mucho lo que pasó con tu pedido. Ya le pasé tu caso al equipo del local y una persona te escribe por aquí en breve para solucionarlo.';
/** Pedidos de las últimas horas a los que responde "¿cómo va mi pedido?" */
const ORDER_STATUS_LOOKBACK_MS = 24 * 60 * 60 * 1000;

export interface BotpressConverseResponse {
  responses: Array<{
    type: string;
    text?: string;
    [key: string]: unknown;
  }>;
}

@Injectable()
export class MetaWhatsAppService {
  private readonly logger = new Logger(MetaWhatsAppService.name);
  private readonly botpressUrl = process.env.BOTPRESS_URL || 'http://localhost:3000';
  private readonly chatQueue = new ChatQueue();
  /** Borrador del pedido de cada chat: si la IA olvida productos o datos al darlo por listo, se completan */
  readonly orderDrafts = new OrderDraftMemory();

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiService: AiService,
    private readonly ordersGateway: OrdersGateway,
    private readonly customers: CustomersService,
    /** Radar de Catástrofes: token vencido, cuenta restringida o límites de Meta */
    @Optional() private readonly health?: SystemHealthService,
  ) { }

  /**
   * Mensaje que el sistema le envió al cliente fuera de la conversación (ej. el valor del domicilio
   * definido en el Kanban): queda en el Inbox y como contexto del asistente si el cliente responde.
   */
  async recordBotMessage(restaurantId: string, customerPhone: string | null | undefined, message: string): Promise<void> {
    if (!customerPhone) return;
    await this.recordChat(restaurantId, customerPhone, [{ role: CHAT_ROLE_MODEL, message }]);
  }

  /** Resultado de un envío por Meta al Radar (falla de token/cuenta/límite o recuperación). Nunca lanza */
  private reportMeta(phoneNumberId: string, failure: any) {
    try {
      if (failure) this.health?.metaFailure(phoneNumberId, failure?.error);
      else this.health?.metaSuccess(phoneNumberId);
    } catch {
      // El radar nunca afecta el envío
    }
  }

  /** true si era la respuesta de un domiciliario a una encuesta (ya atendida). Nunca rompe el chat */
  private async handleDriverSurvey(
    restaurant: { id: string; name: string; satisfactionSurveyEnabled?: boolean | null; planTier?: string | null; enabledFeatures?: unknown },
    senderNumber: string,
    reply: DriverSurveyReply,
    targetPhoneId: string,
    targetToken: string,
    isBaileys: boolean,
  ): Promise<boolean> {
    try {
      return await handleDriverSurveyReply(
        this.prisma,
        { sendText: (to, text) => this.sendTextMessage(targetPhoneId, targetToken, to, text, isBaileys) },
        {
          restaurant: {
            ...restaurant,
            satisfactionSurveyEnabled: restaurant.satisfactionSurveyEnabled === true && hasFeature(restaurant, 'satisfactionSurvey'),
          },
          senderPhone: senderNumber,
          reply,
          onCustomerMessage: (customerPhone, text) => this.recordBotMessage(restaurant.id, customerPhone, text),
        },
      );
    } catch (error: any) {
      this.logger.debug(`Encuesta: no se pudo procesar la respuesta de ${maskPhone(senderNumber)}: ${error?.message || error}`);
      return false;
    }
  }

  /**
   * Pasa el chat a una persona: envía la respuesta final, pausa la IA en esta conversación, deja la
   * alerta de atención requerida (con el motivo) y avisa al panel por WebSocket.
   */
  private async escalateToHuman(
    restaurantId: string,
    customerPhone: string,
    reply: string,
    reason: string,
    channel: { targetPhoneId: string; targetToken: string; isBaileys: boolean },
  ): Promise<void> {
    await this.sendTextMessage(channel.targetPhoneId, channel.targetToken, customerPhone, reply, channel.isBaileys);
    await this.recordChat(restaurantId, customerPhone, [
      { role: CHAT_ROLE_MODEL, message: reply },
      { role: CHAT_ROLE_SYSTEM, message: BOT_PAUSED_MARKER },
      { role: CHAT_ROLE_SYSTEM, message: attentionMarker(reason) },
    ]);
    try {
      this.ordersGateway.emitChatAttention(restaurantId, { customerPhone, reason });
    } catch (error: any) {
      this.logger.error(`No se pudo emitir la alerta del chat ${maskPhone(customerPhone)}: ${error?.message || error}`);
    }
  }

  /**
   * Emite "whatsapp:incoming_message" a la sala del restaurante (nunca a la cocina ni a otro local),
   * con el nombre guardado del cliente si lo hay. Nunca lanza: el aviso no debe frenar la respuesta.
   */
  private async notifyIncomingMessage(
    restaurantId: string,
    customerPhone: string,
    text: string,
    extra: { profileName?: string | null; rawTimestamp?: unknown; requiresHumanAttention: boolean },
  ): Promise<void> {
    try {
      const customer = await this.prisma.customer
        .findUnique({ where: { restaurantId_phone: { restaurantId, phone: customerPhone } }, select: { name: true } })
        .catch(() => null);
      this.ordersGateway.emitIncomingMessage(
        buildIncomingMessageAlert({ restaurantId, phone: customerPhone, text, savedName: customer?.name, ...extra }),
      );
    } catch (error: any) {
      this.logger.debug(`No se pudo avisar al panel del mensaje de ${maskPhone(customerPhone)}: ${error?.message || error}`);
    }
  }

  /**
   * Auditoría del Inbox: guarda en orden los mensajes de un intercambio que no pasó por la IA.
   * Nunca lanza: un fallo al registrar no debe afectar a la respuesta ya enviada.
   */
  private async recordChat(restaurantId: string, customerPhone: string, entries: ChatEntry[]): Promise<void> {
    try {
      // Inserciones secuenciales: createdAt creciente preserva el orden en el Inbox
      for (const entry of entries) {
        await this.prisma.chatHistory.create({ data: { restaurantId, customerPhone, ...entry } });
      }
    } catch (error: any) {
      this.logger.error(`❌ No se pudo registrar el chat de ${maskPhone(customerPhone)} en ChatHistory: ${error?.message || error}`);
    }
  }

  /**
   * Envía un mensaje de texto oficial a WhatsApp utilizando Meta Graph API v22.0
   * @param phoneNumberId ID del número de teléfono del restaurante en Meta Cloud API
   *        (con Baileys: el restaurantId, que identifica su sesión de WhatsApp Web)
   * @param token Token de acceso permanente del restaurante
   * @param to Número de WhatsApp del destinatario (formato internacional)
   * @param body Texto del mensaje a enviar
   */
  /**
   * Botones de respuesta rápida (Meta Cloud API, máximo 3, título de hasta 20 caracteres). Solo Meta:
   * con Baileys se usa texto. Nunca lanza.
   */
  async sendInteractiveButtons(
    phoneNumberId: string,
    token: string,
    to: string,
    body: string,
    buttons: Array<{ id: string; title: string }>,
  ): Promise<any> {
    if (!phoneNumberId || !token) {
      this.logger.warn('⚠️ No se pueden enviar botones: phoneNumberId o token no proporcionados.');
      return null;
    }
    try {
      const response = await fetch(`https://graph.facebook.com/v22.0/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: to.replace(/\D/g, ''),
          type: 'interactive',
          interactive: {
            type: 'button',
            body: { text: body.slice(0, 1024) },
            action: {
              buttons: buttons.slice(0, 3).map((button) => ({ type: 'reply', reply: { id: button.id.slice(0, 256), title: button.title.slice(0, 20) } })),
            },
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) this.logger.error(`❌ [Meta v22.0] Error enviando botones (${response.status}): ${JSON.stringify(data)}`);
      this.reportMeta(phoneNumberId, response.ok ? null : data);
      return data;
    } catch (error: any) {
      this.logger.error(`❌ [Meta v22.0] Fallo enviando botones: ${error?.message || error}`);
      return null;
    }
  }

  async sendTextMessage(
    phoneNumberId: string,
    token: string,
    to: string,
    body: string,
    isBaileys: boolean = false,
  ): Promise<any> {
    if (!phoneNumberId || (!token && !isBaileys)) {
      this.logger.warn('⚠️ No se puede enviar mensaje: phoneNumberId o token no proporcionados.');
      return;
    }

    // Un contacto con LID va tal cual a Baileys, que lo responde en su chat @lid
    const cleanTo = isLidContact(to) ? to : to.replace(/\D/g, '');

    // --- Baileys: se envía el PDF en Base64 ---
    if (isBaileys) {
      const whatsappServiceUrl = baileysSendUrl(phoneNumberId);
      this.logger.log(`📤 [Baileys] Enviando texto a [${maskPhone(cleanTo)}]...`);
      try {
        const response = await fetch(whatsappServiceUrl, {
          method: 'POST',
          headers: internalApiHeaders(),
          body: JSON.stringify({
            to: cleanTo,
            text: body,
          }),
        });
        const result = await response.json();
        this.logger.log(`✅ [Baileys] Respuesta del envío de texto recibida`);
        return result;
      } catch (e: any) {
        this.logger.error(`❌ [Baileys] Fallo envio de texto: ${e.message}`);
        return null;
      }
    }

    const url = `https://graph.facebook.com/v22.0/${phoneNumberId}/messages`;
    this.logger.log(`📤 [Meta v22.0] Enviando mensaje a [${maskPhone(cleanTo)}] (${body.length} caracteres)`);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: cleanTo,
          type: 'text',
          text: { body },
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        this.logger.error(
          `❌ [Meta v22.0] Error de entrega (${response.status}): ${JSON.stringify(data)}`,
        );
        this.reportMeta(phoneNumberId, data);
        return data;
      }
      this.reportMeta(phoneNumberId, null);

      this.logger.log(`✅ [Meta v22.0] Mensaje entregado exitosamente a Meta`);
      return data;
    } catch (error: any) {
      this.logger.error(`❌ [Meta v22.0] Excepción al conectar con Graph API: ${error?.message || error}`);
      throw error;
    }
  }

  /**
   * Envía un documento (PDF, etc.) a WhatsApp utilizando Meta Graph API v22.0
   * @param phoneId ID del número de teléfono en Meta Cloud API (con Baileys: el restaurantId)
   * @param token Token de acceso permanente
   * @param to Número de WhatsApp del destinatario
   * @param documentUrl URL pública del documento
   * @param caption Texto opcional que acompaña al documento
   * @param filename Nombre con el que se mostrará el archivo
   */
  async sendDocumentMessage(
    phoneId: string,
    token: string,
    to: string,
    filePathOrUrl: string,
    filename: string = 'Menu_Restaurante.pdf',
    caption: string = '',
    isBaileys: boolean = false,
  ): Promise<any> {
    if (!phoneId || (!token && !isBaileys)) {
      this.logger.warn('⚠️ No se puede enviar documento: phoneId o token no proporcionados.');
      return;
    }

    const fsLib = require('fs');
    const isLocalFile = !/^https?:\/\//i.test(filePathOrUrl);
    // Un contacto con LID va tal cual a Baileys, que lo responde en su chat @lid
    const cleanTo = isLidContact(to) ? to : to.replace(/\D/g, '');

    try {
      // --- Baileys: se envía el PDF en Base64 ---
      if (isBaileys) {
        const fs = require('fs');
        if (fs.existsSync(filePathOrUrl)) {
          const documentBase64 = fs.readFileSync(filePathOrUrl).toString('base64');
          const whatsappServiceUrl = baileysSendUrl(phoneId);
          this.logger.log(`📤 [Baileys] Enviando PDF a [${maskPhone(cleanTo)}]...`);
          try {
              const response = await fetch(whatsappServiceUrl, {
                method: 'POST',
                headers: internalApiHeaders(),
                body: JSON.stringify({
                  to: cleanTo,
                  document: documentBase64,
                  filename: filename,
                  mimetype: 'application/pdf',
                  caption: caption
                }),
              });
              const result = await response.json();
              this.logger.log(`✅ [Baileys] Respuesta del envío de PDF recibida`);
              return result;
          } catch(e: any) {
              this.logger.error(`❌ [Baileys] Fallo envio de PDF: ${e.message}`);
              return null;
          }
        } else {
          this.logger.error(`❌ EL ARCHIVO NO EXISTE EN EL CONTENEDOR: ${filePathOrUrl}`);
          return null;
        }
      }

      // --- Meta: si es archivo local, se sube primero a Media API ---
      const documentPayload: any = { caption, filename };
      if (isLocalFile) {
        const fileBuffer = fsLib.readFileSync(filePathOrUrl);
        const form = new FormData();
        form.append('messaging_product', 'whatsapp');
        form.append('type', 'application/pdf');
        form.append('file', new Blob([fileBuffer], { type: 'application/pdf' }), filename);
        const uploadRes = await fetch(`https://graph.facebook.com/v22.0/${phoneId}/media`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        });
        const uploadData: any = await uploadRes.json();
        if (!uploadRes.ok || !uploadData.id) {
          this.logger.error(`❌ Error subiendo PDF a Meta: ${JSON.stringify(uploadData)}`);
          return uploadData;
        }
        documentPayload.id = uploadData.id;
      } else {
        documentPayload.link = filePathOrUrl;
      }

      const response = await fetch(`https://graph.facebook.com/v22.0/${phoneId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanTo,
          type: 'document',
          document: documentPayload,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        this.logger.error(`❌ Error enviando documento a ${maskPhone(cleanTo)}: ${JSON.stringify(data)}`);
      } else {
        this.logger.log(`✅ Documento PDF enviado exitosamente a ${maskPhone(cleanTo)}`);
      }
      return data;
    } catch (error: any) {
      this.logger.error(`❌ Excepción enviando documento a ${maskPhone(cleanTo)}: ${error?.message || error}`);
      throw error;
    }
  }

  /**
   * Reenvía un mensaje de texto a Botpress v12 para obtener la respuesta conversacional
   * @param botId Identificador del bot en Botpress asignado al restaurante
   * @param waId Identificador del usuario (número de WhatsApp)
   * @param text Mensaje de texto recibido
   * @returns Lista de respuestas generadas por Botpress
   */
  async forwardToBotpress(botId: string, waId: string, text: string): Promise<string[]> {
    const activeBotId = botId || 'koval-pizzeria-bot';
    const cleanSender = waId.replace(/\D/g, '') || 'whatsapp_user';
    const endpoint = `${this.botpressUrl}/api/v1/bots/${activeBotId}/converse/${cleanSender}`;

    this.logger.log(`🤖 Reenviando a Botpress [bot: ${activeBotId}, user: ${maskPhone(cleanSender)}] (${text.length} caracteres)`);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'text',
          text,
        }),
        signal: AbortSignal.timeout(6000), // Timeout de 6 segundos
      });

      if (!response.ok) {
        throw new Error(`Botpress HTTP Error ${response.status}: ${response.statusText}`);
      }

      const data = (await response.json()) as BotpressConverseResponse;
      const botResponses = data?.responses || [];
      const replyTexts: string[] = [];

      for (const res of botResponses) {
        if (res.text && typeof res.text === 'string' && res.text.trim()) {
          replyTexts.push(res.text.trim());
        }
      }

      return replyTexts;
    } catch (error: any) {
      this.logger.warn(`⚠️ Error comunicando con Botpress [${activeBotId}]: ${error?.message || error}`);
      return [
        '⚠️ Hola, estamos experimentando una breve interrupción en nuestro asistente virtual. Por favor intenta nuevamente en unos minutos.',
      ];
    }
  }

  /**
   * Adjunto de un mensaje entrante: con Meta se descarga por su id; Baileys ya lo subió y manda la
   * referencia. Se guarda en uploads/chat/<restaurantId>/ para el Inbox. Nunca lanza.
   */
  private async captureIncomingMedia(
    restaurantId: string,
    msg: any,
    token: string,
    isBaileys: boolean,
  ): Promise<IncomingMedia | null> {
    const type = MEDIA_MESSAGE_TYPES.find((t) => msg?.[t]);
    if (!type) return null;
    const media = msg[type];
    const name: string | null = media?.filename ?? null;
    if (type === 'video' || type === 'sticker') return { kind: 'unsupported', stored: null, buffer: null };

    try {
      if (isBaileys) {
        const ref = typeof media?.id === 'string' && media.id.startsWith(BAILEYS_MEDIA_PREFIX) ? media.id.slice(BAILEYS_MEDIA_PREFIX.length) : null;
        const filePath = ref ? chatMediaPath(restaurantId, ref) : null;
        const exists = filePath ? await fs.promises.stat(filePath).then((s) => s.isFile()).catch(() => false) : false;
        if (!ref || !exists || ref === MENU_PDF_MEDIA) {
          return { kind: 'unsupported', stored: null, buffer: null };
        }
        const mime = chatMediaMime(ref);
        const kind: ChatMediaKind = mime.startsWith('image/') ? 'image' : mime.startsWith('audio/') ? 'audio' : 'document';
        return { kind, stored: { kind, file: ref, mime, name }, buffer: null };
      }

      if (!media?.id || !token) return { kind: 'unsupported', stored: null, buffer: null };
      const buffer = await this.downloadMedia(media.id, token);
      const stored = await storeChatMedia(restaurantId, buffer, media.mime_type, name);
      return stored ? { kind: stored.kind, stored, buffer } : { kind: 'unsupported', stored: null, buffer };
    } catch (error: any) {
      this.logger.error(`❌ No se pudo guardar el adjunto (${type}) de un mensaje entrante: ${error?.message || error}`);
      return { kind: 'unsupported', stored: null, buffer: null };
    }
  }

  /**
   * Habeas Data (Ley 1581): ¿hay que mostrar el aviso de tratamiento de datos? Si el aviso ya se
   * envió y el cliente siguió escribiendo, se registra su autorización. Nunca bloquea el mensaje.
   */
  private async resolvePrivacyConsent(restaurantId: string, phone: string): Promise<{ needsNotice: boolean }> {
    try {
      const customer = await this.customers.findByPhone(restaurantId, phone);
      if (customer?.termsAcceptedAt) {
        await this.customers.safeTouch(restaurantId, phone);
        return { needsNotice: false };
      }
      const noticeSent = await this.prisma.chatHistory.findFirst({
        where: { restaurantId, customerPhone: phone, role: CHAT_ROLE_MODEL, message: { contains: PRIVACY_NOTICE } },
        select: { id: true },
      });
      await this.customers.safeTouch(restaurantId, phone, { acceptTerms: Boolean(noticeSent) });
      if (noticeSent) this.logger.log(`📋 Autorización de datos (Ley 1581) registrada para [${maskPhone(phone)}]`);
      return { needsNotice: !noticeSent };
    } catch (error: any) {
      this.logger.error(`❌ No se pudo verificar la autorización de datos de ${maskPhone(phone)}: ${error?.message || error}`);
      return { needsNotice: true };
    }
  }

  /**
   * Pedido de la carta web citado en "Acabo de hacer el pedido #07": por turno de la jornada en
   * curso o por el código corto del id (pedidos de las últimas 24 h).
   */
  /** Pedido web citado en un texto ("Acabo de hacer el pedido #07..."); null si no cita ninguno */
  private async findWebOrderInText(restaurantId: string, text: string) {
    const ref = parseWebOrderReference(text);
    return ref ? this.findWebOrder(restaurantId, ref) : null;
  }

  /**
   * Cuándo se registró el último pedido (no cancelado) del cliente en el local: los pines GPS
   * anteriores ya se usaron para ese pedido. Bot (número tal cual) o carta (formato 57...).
   */
  private async lastOrderCreatedAt(restaurantId: string, customerPhone: string): Promise<Date | null> {
    const phones = [...new Set([customerPhone, normalizeColombianPhone(customerPhone)])];
    const last = await this.prisma.order.findFirst({
      where: { restaurantId, customerPhone: { in: phones }, status: { not: OrderStatus.CANCELLED } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return last?.createdAt ?? null;
  }

  private async findWebOrder(restaurantId: string, ref: WebOrderReference) {
    const order =
      'dailyNumber' in ref
        ? await this.prisma.order.findFirst({
            where: { restaurantId, createdAt: { gte: businessDayStart(new Date()) } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            skip: ref.dailyNumber - 1,
          })
        : await this.prisma.order.findFirst({
            where: {
              restaurantId,
              id: { startsWith: ref.idPrefix },
              createdAt: { gte: new Date(Date.now() - ORDER_STATUS_LOOKBACK_MS) },
            },
          });
    if (!order) return null;
    return { order, dailyNumber: 'dailyNumber' in ref ? ref.dailyNumber : await dailyNumberOf(this.prisma, order) };
  }

  /**
   * ¿El pedido web incumple las instrucciones del local? Si la IA falla, se responde el acuse
   * normal: la revisión nunca bloquea un pedido.
   */
  private async reviewWebOrderRules(
    customInstructions: string,
    order: { id: string; orderType: string | null; paymentMethod?: string | null },
  ): Promise<{ reason: string; customerMessage: string } | null> {
    try {
      const items = await this.prisma.orderItem.findMany({
        where: { orderId: order.id },
        select: { quantity: true, menuItem: { select: { name: true } } },
      });
      const review = await this.aiService.reviewWebOrder(
        {
          orderType: order.orderType,
          paymentMethod: order.paymentMethod,
          items: items.map((item) => ({ name: item.menuItem?.name ?? 'Producto', quantity: item.quantity })),
        },
        customInstructions,
      );
      const customerMessage = review.customerMessage?.trim();
      if (!review.hasConflict || !customerMessage) return null;
      return { reason: review.reason?.trim().slice(0, 160) || 'Revisar con el cliente', customerMessage };
    } catch (error: any) {
      this.logger.warn(`No se pudo revisar el pedido web ${order.id} con las instrucciones del local: ${error?.message || error}`);
      return null;
    }
  }

  /** Deja la alerta en las notas del pedido (Kanban y KDS la ven en vivo) */
  private async flagWebOrderConflict(restaurantId: string, order: { id: string; notes: string | null }, dailyNumber: number, reason: string) {
    try {
      const note = `⚠️ Revisar con el cliente: ${reason}`;
      const updated = await this.prisma.order.update({
        where: { id: order.id },
        data: { notes: order.notes?.trim() ? `${order.notes.trim()}\n${note}` : note },
        include: { items: { include: { menuItem: true } } },
      });
      this.ordersGateway.emitOrderUpdated(restaurantId, { ...updated, dailyNumber });
    } catch (error: any) {
      this.logger.warn(`No se pudo marcar el pedido ${order.id}: ${error?.message || error}`);
    }
  }

  /** "¿Cómo va mi pedido?": último pedido del cliente (24 h) con su estado real */
  private async buildOrderStatusReply(restaurantId: string, customerPhone: string): Promise<string> {
    const order = await this.prisma.order.findFirst({
      where: { restaurantId, customerPhone, createdAt: { gte: new Date(Date.now() - ORDER_STATUS_LOOKBACK_MS) } },
      orderBy: { createdAt: 'desc' },
    });
    if (!order) return buildOrderStatusMessage(null, null);
    return buildOrderStatusMessage(order, await dailyNumberOf(this.prisma, order));
  }

  /** Pedido recién registrado del cliente al que todavía se le pueden sumar productos */
  /**
   * Pedido reciente al que se le pueden sumar productos. Nunca uno pagado ni con link de pago:
   * el repartidor no cobraría lo agregado ("Pagado en línea: no cobrar") y Wompi rechazaría el
   * pago del link viejo por monto distinto. En esos casos lo nuevo va como pedido aparte.
   */
  private async findOpenOrderForAddOn(restaurantId: string, customerPhone: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        restaurantId,
        customerPhone,
        status: { in: [...ADD_ON_STATUSES] as OrderStatus[] },
        archivedAt: null,
        createdAt: { gte: new Date(Date.now() - ADD_ON_WINDOW_MS) },
        paymentStatus: { not: 'PAID' },
        paymentReference: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    return order ? { order, dailyNumber: await dailyNumberOf(this.prisma, order) } : null;
  }

  /** Pedido reciente que NO admite adiciones por estar pagado o con link de pago (para avisarlo) */
  private async findLockedOrderForAddOn(restaurantId: string, customerPhone: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        restaurantId,
        customerPhone,
        status: { in: [...ADD_ON_STATUSES] as OrderStatus[] },
        archivedAt: null,
        createdAt: { gte: new Date(Date.now() - ADD_ON_WINDOW_MS) },
        OR: [{ paymentStatus: 'PAID' }, { paymentReference: { not: null } }],
      },
      orderBy: { createdAt: 'desc' },
    });
    return order
      ? { dailyNumber: await dailyNumberOf(this.prisma, order), paid: order.paymentStatus === 'PAID' }
      : null;
  }

  /** Suma productos (precios de la BD) a un pedido existente y avisa al Kanban/KDS; devuelve el nuevo total */
  private async appendItemsToOrder(
    order: { id: string; restaurantId: string; total: number; notes: string | null },
    lines: OrderLine[],
    dailyNumber: number,
    /** Algún producto controla unidades: se descuentan en la misma transacción (OUT_OF_STOCK si no alcanzan) */
    tracksStock = false,
  ): Promise<number> {
    const extraNotes = lines.filter((l) => l.notes).map((l) => `${l.name}: ${l.notes}`);
    let stockLevels: StockLevel[] = [];
    const appendItems = (client: Prisma.TransactionClient, reservedIds: Set<string>) => client.order.update({
      where: { id: order.id },
      data: {
        subtotal: { increment: orderTotal(lines) },
        total: { increment: orderTotal(lines) },
        notes: [order.notes, `➕ Adición: ${lines.map((l) => `${l.quantity}x ${l.name}`).join(', ')}`, ...extraNotes]
          .filter(Boolean)
          .join('\n'),
        items: {
          create: lines.map(({ menuItemId, quantity, unitPrice, subtotal }) => ({
            menuItemId,
            quantity,
            unitPrice,
            subtotal,
            ...(reservedIds.has(menuItemId) ? { stockReserved: true } : {}),
          })),
        },
      },
      include: { items: { include: { menuItem: true } } },
    });
    const updated = tracksStock
      ? await this.prisma.$transaction(async (tx) => {
          const reserved = await reserveStock(tx, order.restaurantId, lines);
          stockLevels = reserved.levels;
          return appendItems(tx, reserved.reservedIds);
        })
      : await appendItems(this.prisma, new Set());
    this.ordersGateway.emitOrderUpdated(order.restaurantId, { ...updated, dailyNumber });
    const stockAlerts = stockAlertsOf(stockLevels);
    if (stockAlerts.length > 0) this.ordersGateway.emitStockAlerts(order.restaurantId, stockAlerts);
    this.logger.log(`➕ Adición al pedido ${order.id} (turno ${formatDailyNumber(dailyNumber)}): nuevo total $${updated.total}`);
    return updated.total;
  }

  /**
   * Comprobante de pago: una imagen o PDF que llega poco después de un pedido sin pagar del mismo
   * cliente queda adjunta al pedido; el Kanban la muestra para que el local valide y marque el pago.
   */
  private async attachPaymentProof(restaurantId: string, customerPhone: string, stored: StoredChatMedia) {
    if (stored.kind === 'audio') return null;
    const order = await this.prisma.order.findFirst({
      where: {
        restaurantId,
        customerPhone,
        status: { not: OrderStatus.CANCELLED },
        paymentStatus: { not: 'PAID' },
        createdAt: { gte: new Date(Date.now() - PAYMENT_PROOF_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!order) return null;

    const updated = await this.prisma.order.update({
      where: { id: order.id },
      data: { paymentProofUrl: stored.file, paymentProofAt: new Date() },
      include: { items: { include: { menuItem: true } } },
    });
    const dailyNumber = await dailyNumberOf(this.prisma, updated);
    this.ordersGateway.emitOrderUpdated(restaurantId, { ...updated, dailyNumber });
    this.logger.log(`🧾 Comprobante adjuntado al pedido ${updated.id} (turno ${formatDailyNumber(dailyNumber)})`);
    return { ...updated, dailyNumber };
  }

  async downloadMedia(mediaId: string, token: string): Promise<Buffer> {
    // 1. Obtener URL de descarga del nodo de media
    const res = await fetch(`https://graph.facebook.com/v22.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (!data.url) throw new Error('No se pudo obtener la URL del media HTTP ' + res.status);

    // 2. Descargar el binario
    const mediaRes = await fetch(data.url, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const arrayBuffer = await mediaRes.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Procesa el payload del webhook de Meta en segundo plano (asíncrono no bloqueante)
   * Resuelve dinámicamente el restaurante en PostgreSQL según el verifyToken o phoneNumberId
   * @param payload Objeto webhook entrante de Meta
   * @param verifyToken Token de verificación recibido en la URL
   */
  /**
   * BYOA: identifica a qué restaurantes se refiere un webhook de Meta a partir de su payload
   * (phone_number_id de cada cambio y WABA id de cada entrada) y devuelve su App Secret.
   * El payload aún NO es de confianza: solo se usa para saber con qué secreto verificar la firma.
   */
  async findWebhookRestaurants(
    payload: any,
  ): Promise<Array<{ id: string; name: string; metaAppSecret: string | null }>> {
    const entries: any[] = Array.isArray(payload?.entry) ? payload.entry : [];
    const phoneIds = new Set<string>();
    const wabaIds = new Set<string>();

    for (const entry of entries) {
      if (typeof entry?.id === 'string' && entry.id) wabaIds.add(entry.id);
      const changes: any[] = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const phoneId = change?.value?.metadata?.phone_number_id;
        if (typeof phoneId === 'string' && phoneId) phoneIds.add(phoneId);
      }
    }

    if (phoneIds.size === 0 && wabaIds.size === 0) return [];

    return this.prisma.restaurant.findMany({
      where: {
        OR: [
          ...(phoneIds.size ? [{ whatsappPhoneId: { in: [...phoneIds] } }] : []),
          ...(wabaIds.size ? [{ whatsappWabaId: { in: [...wabaIds] } }] : []),
        ],
      },
      select: { id: true, name: true, metaAppSecret: true },
    });
  }

  /**
   * @param trustedRestaurantIds Webhooks de Meta: restaurantes cuya firma ya se verificó.
   *        El mensaje SOLO puede procesarse para uno de ellos (evita que un tenant con su
   *        propio App Secret inyecte mensajes en otro restaurante vía el verifyToken de la URL).
   */
  async processIncomingWebhook(
    payload: MetaWebhookPayloadDto | any,
    verifyToken: string,
    isBaileys: boolean = false,
    trustedRestaurantIds?: string[],
  ): Promise<void> {
    // Mensajes en ráfaga del mismo chat: de a uno y en orden (ver ChatQueue)
    const value = payload?.entry?.[0]?.changes?.[0]?.value;
    const from = value?.messages?.[0]?.from;
    const run = () => this.handleIncomingWebhook(payload, verifyToken, isBaileys, trustedRestaurantIds);
    if (!from) return run();
    const line = value?.metadata?.phone_number_id || payload?.entry?.[0]?.id || verifyToken;
    return this.chatQueue.run(`${line}|${from}`, run);
  }

  private async handleIncomingWebhook(
    payload: MetaWebhookPayloadDto | any,
    verifyToken: string,
    isBaileys: boolean,
    trustedRestaurantIds?: string[],
  ): Promise<void> {
    try {
      const entry = payload?.entry?.[0];
      const change = entry?.changes?.[0];
      const value = change?.value;

      if (!value) {
        this.logger.debug('Webhook recibido sin estructura válida value/changes');
        return;
      }

      // Si es una notificación de estado (entregado, leído, etc.), no procesar como mensaje
      if (value.statuses && !value.messages) {
        this.logger.debug(`Notificación de estado Meta recibida: ${value.statuses[0]?.status}`);
        return;
      }

      const messages = value.messages;
      if (!messages || messages.length === 0) {
        return;
      }

      const incomingMsg = messages[0];
      const senderNumber = incomingMsg.from;
      const phoneNumberId = value.metadata?.phone_number_id;
      const displayPhoneNumber = value.metadata?.display_phone_number;

      // 1. Búsqueda Multi-Tenant del restaurante en PostgreSQL
      const searchConditions: any[] = [];
      if (verifyToken) {
        searchConditions.push({ whatsappVerifyToken: verifyToken });
        searchConditions.push({ slug: verifyToken });
      }
      if (phoneNumberId) {
        searchConditions.push({ whatsappPhoneId: phoneNumberId });
      }

      if (searchConditions.length === 0) {
        this.logger.warn('⚠️ Webhook recibido sin verifyToken ni phoneNumberId identificable.');
        return;
      }

      const restaurant = await this.prisma.restaurant.findFirst({
        where: trustedRestaurantIds
          ? {
              // Meta: solo restaurantes con firma verificada, identificados por el payload firmado.
              // Baileys: el restaurante dueño de la sesión (x-restaurant-id con clave interna).
              id: { in: trustedRestaurantIds },
              ...(phoneNumberId && !isBaileys ? { whatsappPhoneId: phoneNumberId } : {}),
            }
          : { OR: searchConditions },
      });

      if (!restaurant) {
        this.logger.warn(
          `⚠️ [Multi-Tenant] No se encontró ningún restaurante registrado en BD para phoneNumberId="${phoneNumberId}"`,
        );
        return;
      }

      // Línea de Meta verificada (webhook firmado): su número pasa a ser el de la carta pública
      if (!isBaileys && displayPhoneNumber) {
        void syncWhatsAppBotNumber(this.prisma, restaurant.id, displayPhoneNumber, restaurant.whatsappBotNumber);
      }

      // 2. Validar que el restaurante tenga configuradas sus credenciales oficiales de Meta.
      //    Baileys no las necesita: responde por la sesión del restaurante, cuya llave
      //    (restaurantId) viaja en targetPhoneId.
      const targetToken = isBaileys ? '' : restaurant.whatsappToken || '';
      const targetPhoneId = isBaileys ? restaurant.id : restaurant.whatsappPhoneId || phoneNumberId;

      if (!isBaileys && (!targetToken || !targetPhoneId)) {
        this.logger.warn(
          `⚠️ [Multi-Tenant] El restaurante "${restaurant.name}" (${restaurant.slug}) no tiene configurado whatsappToken o whatsappPhoneId en el Dashboard. Abortando despacho.`,
        );
        return;
      }

      // 2.2. Domiciliario respondiendo SÍ / NO a la encuesta de un pedido (botón de Meta o texto en
      //      Baileys): se procesa aquí, sin IA ni tokens, y no entra al flujo de clientes
      const surveyReply = parseDriverSurveyReply(incomingMsg?.interactive?.button_reply?.id || extractPlainText(incomingMsg));
      if (surveyReply && (await this.handleDriverSurvey(restaurant, senderNumber, surveyReply, targetPhoneId, targetToken, isBaileys))) {
        return;
      }

      // 2.3. Adjuntos (fotos, comprobantes, PDFs, notas de voz): se guardan para verlos en el Inbox
      const media = await this.captureIncomingMedia(restaurant.id, incomingMsg, targetToken, isBaileys);
      const caption = extractPlainText(incomingMsg);
      const incomingLabel = media ? describeChatMedia(media.kind, caption, media.stored?.name) : caption;
      const userEntry = (message: string): ChatEntry => ({ role: CHAT_ROLE_USER, message, ...mediaFields(media?.stored) });
      // Imagen o PDF tras un pedido sin pagar: es su comprobante (queda adjunto al pedido en el Kanban)
      const proofOrder = media?.stored ? await this.attachPaymentProof(restaurant.id, senderNumber, media.stored) : null;

      // "Acabo de hacer el pedido #07" (mensaje que arma la carta web): se busca antes de la pausa
      const webOrderRef = parseWebOrderReference(caption);
      const textWebOrder = webOrderRef ? await this.findWebOrder(restaurant.id, webOrderRef) : null;

      // 2.4. Handover humano: el equipo atiende esta conversación desde el Inbox. Se registra el
      //      mensaje del cliente (sin transcribir audio ni llamar a la IA) y no se responde nada.
      //      Excepción: el acuse del comprobante y el del pedido web son textos fijos (sin IA) y el
      //      cliente no debe quedarse sin saber que su pedido o su pago llegaron.
      const botPaused = (await getHandoverState(this.prisma, restaurant.id, senderNumber)).botPaused;

      // 2.41. Aviso en vivo a la caja (badge, toast y sonido del panel), también con el bot pausado o el
      //       local cerrado. Solo mensajes de clientes: los del propio bot (fromMe) no llegan aquí y las
      //       respuestas de domiciliarios a la encuesta ya salieron en el paso 2.2.
      if (incomingLabel) {
        await this.notifyIncomingMessage(restaurant.id, senderNumber, incomingLabel, {
          profileName: value?.contacts?.[0]?.profile?.name,
          rawTimestamp: incomingMsg?.timestamp,
          requiresHumanAttention: botPaused,
        });
      }
      if (botPaused && !proofOrder && !textWebOrder) {
        this.logger.log(`👤 [${restaurant.name}] Bot pausado para [${maskPhone(senderNumber)}]: lo atiende un humano`);
        if (incomingLabel) await this.recordChat(restaurant.id, senderNumber, [userEntry(incomingLabel)]);
        return;
      }
      if (botPaused) {
        this.logger.log(`👤 [${restaurant.name}] Bot pausado para [${maskPhone(senderNumber)}]: solo el acuse automático (sin IA)`);
      }

      // 2.42. Habeas Data (Ley 1581): la primera respuesta del bot lleva el aviso de tratamiento de
      //       datos; si el cliente sigue escribiendo, queda su autorización (Customer.termsAcceptedAt)
      let privacyNoticePending = (await this.resolvePrivacyConsent(restaurant.id, senderNumber)).needsNotice;
      const withNotice = (text: string) => {
        if (!privacyNoticePending) return text;
        privacyNoticePending = false;
        return withPrivacyNotice(text);
      };

      // 2.45. Comprobante recibido: acuse inmediato, sin IA (también con el local ya cerrado)
      if (proofOrder) {
        const ack = withNotice(PAYMENT_PROOF_ACK(proofOrder.dailyNumber));
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, ack, isBaileys);
        await this.recordChat(restaurant.id, senderNumber, [userEntry(incomingLabel), { role: CHAT_ROLE_MODEL, message: ack }]);
        return;
      }

      // 2.5. Escudo de horario: con el local cerrado (botón de emergencia o fuera de horario)
      //      no se transcribe audio ni se llama a la IA; se responde con el mensaje de cierre.
      if (isRestaurantClosed(restaurant)) {
        this.logger.log(`🌙 [${restaurant.name}] Local cerrado: respuesta estática a [${maskPhone(senderNumber)}] sin IA`);
        const closedMessage = withNotice(buildClosedMessage(restaurant));
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, closedMessage, isBaileys);
        // Auditoría del Inbox: el audio no se transcribe con el local cerrado
        await this.recordChat(restaurant.id, senderNumber, [
          ...(incomingLabel ? [userEntry(incomingLabel)] : []),
          { role: CHAT_ROLE_MODEL, message: closedMessage },
        ]);
        return;
      }

      // 3. Extraer el texto del mensaje según su tipo
      let messageText = caption;
      if (!messageText && media?.kind === 'audio' && media.stored) {
        this.logger.log(`🎙️ Nota de voz recibida (${media.stored.file}). Transcribiendo...`);
        try {
          const audioBuffer = media.buffer ?? (await readChatMedia(restaurant.id, media.stored.file));
          if (audioBuffer) {
            const audioMime = media.stored.mime;
            messageText = await withAiUsageContext({ restaurantId: restaurant.id }, () =>
              this.aiService.transcribeAudio(audioBuffer, audioMime),
            );
            this.logger.log(`🎙️ Audio transcrito con éxito (${messageText.length} caracteres)`);
          }
        } catch (audioErr: any) {
          this.logger.error(`❌ Error al procesar audio: ${audioErr?.message || audioErr}`);
        }
      }

      // Foto o documento sin texto (y que no es comprobante): la IA no ve imágenes; se acusa recibo
      if (!messageText?.trim() && media && media.kind !== 'audio') {
        const imageReply = withNotice(IMAGE_RECEIVED_REPLY);
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, imageReply, isBaileys);
        await this.recordChat(restaurant.id, senderNumber, [userEntry(incomingLabel), { role: CHAT_ROLE_MODEL, message: imageReply }]);
        return;
      }

      if (!messageText || !messageText.trim()) {
        // Nota de voz que no se pudo transcribir: al menos queda en el Inbox
        if (media) await this.recordChat(restaurant.id, senderNumber, [userEntry(incomingLabel)]);
        this.logger.debug(`Mensaje recibido de ${maskPhone(senderNumber)} sin contenido de texto o caption soportado`);
        return;
      }

      this.logger.log(
        `📩 [${restaurant.name}] Mensaje entrante de [${maskPhone(senderNumber)}] (PhoneID: ${targetPhoneId}) [${messageText.length} caracteres]`,
      );

      // 3.9. "Acabo de hacer el pedido #07" (mensaje que arma la carta web): acuse fijo de recibido y
      //      en preparación, sin IA (la IA llegó a responder que ya iba "en camino")
      const webOrder =
        messageText === caption ? textWebOrder : await this.findWebOrderInText(restaurant.id, messageText);
      if (webOrder) {
        const { order, dailyNumber } = webOrder;
        const isSameCustomer = normalizeColombianPhone(order.customerPhone) === normalizeColombianPhone(senderNumber);
        // Si escribe desde otro número, no se le muestran datos del pedido: solo el nombre que puso
        const name = (isSameCustomer ? order.customerName : nameFromWebOrderMessage(messageText))?.split(/\s+/)[0] ?? null;
        const alreadyOut = order.status === OrderStatus.DELIVERED || order.status === OrderStatus.CANCELLED;

        // Con instrucciones especiales, el pedido armado en la carta se revisa contra ellas antes de
        // darlo por cerrado (ej. jugo natural a domicilio). Sin instrucciones: acuse fijo, sin IA.
        const conflict =
          !botPaused && !alreadyOut && isSameCustomer && restaurant.customInstructions?.trim()
            ? await withAiUsageContext({ restaurantId: restaurant.id }, () =>
                this.reviewWebOrderRules(restaurant.customInstructions!, order),
              )
            : null;
        if (conflict) {
          const conflictReply = withNotice(buildWebOrderConflictMessage(dailyNumber, name, conflict.customerMessage));
          this.logger.warn(`⚠️ [${restaurant.name}] Pedido web ${order.id} choca con las instrucciones del local: ${conflict.reason}`);
          await this.flagWebOrderConflict(restaurant.id, order, dailyNumber, conflict.reason);
          await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, conflictReply, isBaileys);
          // Una persona del equipo ajusta el pedido (el bot no edita productos de un pedido ya creado)
          await this.recordChat(restaurant.id, senderNumber, [
            userEntry(messageText.trim()),
            { role: CHAT_ROLE_MODEL, message: conflictReply },
            { role: CHAT_ROLE_SYSTEM, message: BOT_PAUSED_MARKER },
          ]);
          return;
        }

        const reply = withNotice(
          alreadyOut
            ? buildOrderStatusMessage(order, dailyNumber)
            : buildWebOrderReceivedMessage(order, dailyNumber, name, restaurant.paymentDetails),
        );
        this.logger.log(`🧾 [${restaurant.name}] Acuse del pedido web ${order.id} (turno ${formatDailyNumber(dailyNumber)}) a [${maskPhone(senderNumber)}]`);
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, reply, isBaileys);
        await this.recordChat(restaurant.id, senderNumber, [userEntry(messageText.trim()), { role: CHAT_ROLE_MODEL, message: reply }]);
        return;
      }

      // 4. Obtener el menú disponible del restaurante desde Prisma
      const menuItems = await this.prisma.menuItem.findMany({
        where: { isAvailable: true, deletedAt: null, restaurantId: restaurant.id },
        include: { category: { select: { name: true } } },
      });

      const lowerMsg = messageText.toLowerCase().trim();

      // Sin comando "reset" público: un cliente que escribe "reset" es un mensaje más. El reinicio
      // de contexto es interno (ChatsService.resetContext, desde el panel) y la sesión caduca sola
      // tras CHAT_SESSION_TTL_MS sin mensajes.

      // --- 4. INTERCEPTOR DE RESPUESTAS RÁPIDAS (Bypass de IA) ---
      // Limpiamos la puntuación del mensaje para comparar palabras exactas (ej. "Hola!" -> "hola")
      const normalizedMsg = lowerMsg.replace(/[.,!?¡¿]/g, '').trim();

      const autoReplies = await this.prisma.autoReply.findMany({
        where: { restaurantId: restaurant.id, isActive: true },
      });

      const matchedReply = autoReplies.find((reply) =>
        reply.responseType !== 'DYNAMIC_MENU' &&
        reply.triggerWords.some((word) => normalizedMsg === word.toLowerCase()),
      );

      if (matchedReply) {
        this.logger.log(`⚡ Interceptor activado para restaurante ${restaurant.id}. Bypass de IA.`);
        let finalResponse = '';

        if (matchedReply.responseType === 'TEXT') {
          finalResponse = matchedReply.responseBody || 'Hola, ¿en qué podemos ayudarte?';
        } else if (matchedReply.responseType === 'WEB_LINK') {
          finalResponse = matchedReply.responseBody?.trim() || menuLinkReply(menuWebUrl(restaurant));
        } else if (matchedReply.responseType === 'PDF_DOCUMENT' && !isHttpUrl(matchedReply.responseBody)) {
          // PDF sin URL válida configurada: la carta web en vivo (nunca un PDF de prueba)
          this.logger.warn(`⚠️ Respuesta rápida PDF sin URL válida en ${restaurant.id}: se envía la carta web`);
          finalResponse = menuLinkReply(menuWebUrl(restaurant));
        } else if (matchedReply.responseType === 'PDF_DOCUMENT') {
          const pdfUrl = matchedReply.responseBody!.trim();
          const pdfCaption = withNotice('📄 Aquí tienes nuestro menú. ¡Dime qué te gustaría ordenar!');
          await this.sendDocumentMessage(targetPhoneId, targetToken, senderNumber, pdfUrl, "Menu.pdf", pdfCaption, isBaileys);
          await this.recordChat(restaurant.id, senderNumber, [
            userEntry(messageText.trim()),
            {
              role: CHAT_ROLE_MODEL,
              message: pdfCaption,
              mediaType: 'document',
              mediaUrl: /^https?:\/\//i.test(pdfUrl) ? pdfUrl : null,
              mediaName: 'Menu.pdf',
              mediaMime: 'application/pdf',
            },
          ]);
          return; // Detiene la ejecución de IA
        }

        finalResponse = withNotice(finalResponse);
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, finalResponse, isBaileys);
        await this.recordChat(restaurant.id, senderNumber, [
          userEntry(messageText.trim()),
          { role: CHAT_ROLE_MODEL, message: finalResponse },
        ]);
        return; // Detiene la ejecución aquí (Costo IA: $0)
      }
      // --- FIN INTERCEPTOR ---

      const menuString = menuItems
        // La categoría permite a la IA distinguir platos principales de bebidas/acompañamientos (upselling)
        .map((i) => {
          // Oferta vigente: la IA puede mencionarla (el precio que cobra siempre es Precio)
          const before = activeCompareAtPrice(i);
          // Stock diario: "AGOTADO HOY" o "Quedan N" (sin control de unidades, nada)
          // Descripción: la IA no sugiere un acompañamiento que el plato ya incluye ("con papas")
          const description = i.description?.replace(/\s+/g, ' ').trim().slice(0, 160);
          return `ID: ${i.id} | Categoría: ${i.category?.name ?? '-'} | Nombre: ${i.name} | Precio: ${i.price}${before !== null ? ` | Oferta (antes ${before})` : ''}${stockTag(i)}${description ? ` | Descripción: ${description}` : ''}`;
        })
        .join('\n');

      // 4.5. Obtener historial de conversación previo (últimos 20 mensajes desde el último reset)
      const lastReset = await this.prisma.chatHistory.findFirst({
        where: {
          restaurantId: restaurant.id,
          customerPhone: senderNumber,
          role: CHAT_ROLE_SYSTEM,
          message: RESET_CONTEXT_MARKER,
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      const rawHistory = await this.prisma.chatHistory.findMany({
        where: {
          restaurantId: restaurant.id,
          customerPhone: senderNumber,
          // Los mensajes del equipo (agent) también dan contexto a la IA al reanudar el bot
          role: { in: [CHAT_ROLE_USER, CHAT_ROLE_MODEL, CHAT_ROLE_AGENT] },
          ...(lastReset ? { createdAt: { gt: lastReset.createdAt } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
      // Solo la sesión activa: tras 3 h sin mensajes no se arrastra el carrito ni un pedido viejo
      const chatHistory = activeSessionHistory(rawHistory.reverse());
      if (rawHistory.length > 0 && chatHistory.length === 0) {
        this.logger.log(`🕒 Sesión nueva para [${maskPhone(senderNumber)}]: más de 3 h sin mensajes, contexto anterior descartado`);
      }

      // Módulos del plan del local (PRO / sin dato = todos): reservas, promociones y multisede
      const planFeatures = resolveFeatures(restaurant);
      // Promociones "gancho" activas (Ajustes > Promociones): cada una se muestra una sola vez por
      // conversación (saludo, categoría o antes del "¿Confirmas?"). Si fallan, el chat sigue sin ellas
      const promotions = planFeatures.promotions ? await loadActivePromotions(this.prisma, restaurant.id) : [];
      const promotionCtx = {
        restaurantId: restaurant.id,
        customerPhone: senderNumber,
        since: promotionSessionStart(new Date(), CHAT_SESSION_TTL_MS, chatHistory[0]?.createdAt, lastReset?.createdAt),
      };

      // 4.6. Atajo instantáneo: un saludo simple o "menú/carta" se responde sin esperar a la IA (que en
      //      un pico de demanda puede tardar), con el enlace a la carta. Con un resumen pendiente de
      //      "¿Confirmas?" no aplica: el mensaje sigue el flujo de confirmación.
      const quickIntent = detectQuickIntent(messageText);
      if (quickIntent && !hasPendingConfirmation(chatHistory)) {
        const greetingPromo = quickIntent === 'greeting' ? await promotionToOffer(this.prisma, promotions, 'ON_GREETING', promotionCtx) : null;
        const quickReply = withNotice(
          [
            buildQuickReply(quickIntent, restaurant.name, menuWebUrl(restaurant), dayPartOf(new Date()), {
              reservationsEnabled: restaurant.reservationsEnabled === true && planFeatures.reservations,
            }),
            greetingPromo,
          ]
            .filter(Boolean)
            .join('\n\n'),
        );
        this.logger.log(`⚡ [${restaurant.name}] Atajo de ${quickIntent === 'menu' ? 'carta' : 'saludo'} para [${maskPhone(senderNumber)}] sin IA`);
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, quickReply, isBaileys);
        await this.recordChat(restaurant.id, senderNumber, [userEntry(messageText.trim()), { role: CHAT_ROLE_MODEL, message: quickReply }]);
        return;
      }

      // Guardar el mensaje del usuario en el historial (con su adjunto: foto con texto, nota de voz)
      await this.prisma.chatHistory.create({
        data: {
          restaurantId: restaurant.id,
          customerPhone: senderNumber,
          role: 'user',
          message: messageText.trim(),
          ...mediaFields(media?.stored),
        },
      });

      // 5. Procesar el mensaje con Inteligencia Artificial (Gemini). Si falla (incluso tras el
      //    reintento), se responde igual: el cliente nunca se queda sin respuesta
      // Multisede: con 2 o más sedes activas el cliente elige a cuál envía su pedido (domicilio,
      // recoger o reserva) viendo el nombre y la dirección de cada una. Con 0 o 1 no se pregunta.
      // Sin el módulo Multisede: solo la sede principal (no se pregunta la sede)
      const allBranches = await activeBranchesOf(this.prisma, restaurant.id);
      const branches = planFeatures.multiBranch ? allBranches : allBranches.slice(0, 1);
      const multiBranch = branches.length > 1;
      // Instrucciones especiales del local (Ajustes > Perfil): van al final del prompt
      const customInstructions = restaurant.customInstructions?.trim() || null;
      // Reservas de mesa (Ajustes > Mesas y reservas): las mesas activas con sus sillas van al prompt.
      // La columna siempre existe; sin ella (registros viejos en memoria) la IA se llama como antes
      const reservationsOn = restaurant.reservationsEnabled === true && planFeatures.reservations;
      const reservationSettings =
        typeof restaurant.reservationsEnabled === 'boolean'
          ? {
              enabled: reservationsOn,
              mode: resolveReservationMode(restaurant.reservationMode),
              tables: reservationsOn
                ? await this.prisma.restaurantTable.findMany({
                    where: { restaurantId: restaurant.id, isActive: true },
                    select: { number: true, seats: true, label: true },
                    orderBy: [{ seats: 'asc' }, { number: 'asc' }],
                  })
                : [],
              todayLabel: todayLabel(),
            }
          : null;
      const aiExtras = {
        ...(reservationSettings ? { reservations: reservationSettings } : {}),
        // Solo con promociones activas (la IA sabe responder si el cliente las pide)
        ...(promotions.length > 0
          ? { promotions: promotions.map(({ title, messageTemplate }) => ({ title, messageTemplate })) }
          : {}),
        ...(multiBranch ? { branches: branches.map(({ name, address }) => ({ name, address })) } : {}),
        ...(customInstructions ? { customInstructions } : {}),
        // Sugerencias del asistente (Ajustes > Asistente): el modo y los productos marcados disponibles.
        // La columna siempre tiene valor (AUTO por defecto)
        ...(restaurant.recommendationMode
          ? {
              recommendation: {
                mode: resolveRecommendationMode(restaurant.recommendationMode),
                recommended: menuItems.filter((item) => item.isRecommended && !isSoldOutToday(item)).map((item) => item.name),
              },
            }
          : {}),
      };
      // Sin sedes ni instrucciones la IA se llama exactamente como antes
      const aiOptions: [] | [typeof aiExtras] = Object.keys(aiExtras).length > 0 ? [aiExtras] : [];

      let aiResult: OrderIntent;
      try {
        // El consumo de tokens queda cargado a este restaurante (AiUsageLog)
        aiResult = await withAiUsageContext({ restaurantId: restaurant.id }, () =>
          this.aiService.parseOrderIntent(messageText.trim(), menuString, chatHistory, restaurant.name, ...aiOptions),
        );
      } catch (error: any) {
        this.logger.error(`❌ La IA no pudo procesar el mensaje de ${maskPhone(senderNumber)}: ${error?.message || error}`);
        const fallbackReply = withNotice(AI_FALLBACK_REPLY);
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, fallbackReply, isBaileys);
        await this.recordChat(restaurant.id, senderNumber, [{ role: CHAT_ROLE_MODEL, message: fallbackReply }]);
        return;
      }

      // 5.0. Borrador del pedido: la IA a veces olvida al dar el pedido por listo algo que el cliente ya
      //      dijo (el carrito, el nombre, la dirección) y promete un resumen que el sistema no puede armar.
      //      Se acumula lo que extrae en cada turno y, al cerrar un domicilio/recoger, se completa lo vacío.
      const draft = this.orderDrafts.merge(restaurant.id, senderNumber, aiResult, lastReset?.createdAt);
      // 5.0.1. La confirmación se ancla al resumen. Lo que se registra al aceptar es exactamente lo que
      //        mostró el último resumen con "¿Confirmas?" (la IA a veces olvida los productos o que era
      //        una adición), y sin un resumen como último mensaje del bot no hay nada que confirmar
      //        (pasó: "gracias" tras sumar una adición registró otra vez el pedido anterior).
      const lastBot = lastBotMessage(chatHistory);
      const asksConfirmation = Boolean(lastBot?.includes('¿Confirmas?'));
      const plainYes = asksConfirmation && isPlainAffirmative(messageText);
      if ((aiResult.intent === 'ORDER' || aiResult.intent === 'RESERVATION') && asksConfirmation && (aiResult.customerConfirmed || plainYes)) {
        const summary = aiResult.intent === 'ORDER' ? this.orderDrafts.pendingSummary(restaurant.id, senderNumber, lastBot) : null;
        if (summary && (aiResult.items.length === 0 || plainYes)) {
          this.logger.warn(`✅ [${maskPhone(senderNumber)}] aceptó el resumen: se registra lo que mostró el resumen`);
          aiResult = applyConfirmedSummary(aiResult, summary);
        } else if (!aiResult.customerConfirmed) {
          // "Sí, perfecto" a secas al resumen es la confirmación, aunque la IA no la marque
          this.logger.warn(`✅ [${maskPhone(senderNumber)}] aceptó el resumen y la IA no lo marcó: se toma como confirmación`);
          aiResult = { ...aiResult, customerConfirmed: true, readyToConfirm: true };
        }
      } else if (aiResult.intent === 'ORDER' && aiResult.customerConfirmed && lastBot !== null && !asksConfirmation) {
        // Si la IA además dice "registrado" sin un pedido reciente, se le muestra el resumen (o lo que falte)
        const claims = claimsRegistered(aiResult.responseToUser);
        const lastOrderAt = claims ? await this.lastOrderCreatedAt(restaurant.id, senderNumber) : null;
        const claimIsTrue = lastOrderAt !== null && Date.now() - lastOrderAt.getTime() < DUPLICATE_ORDER_WINDOW_MS;
        this.logger.warn(`🚫 [${maskPhone(senderNumber)}] la IA marcó una confirmación sin resumen pendiente: no se registra nada`);
        aiResult = { ...aiResult, customerConfirmed: false, readyToConfirm: claims && !claimIsTrue };
      }
      if (isOrderClosing(aiResult, draft)) {
        const { ai: completed, restored } = fillFromDraft(aiResult, draft);
        if (restored.length > 0) {
          this.logger.warn(`🛒 La IA olvidó datos del pedido de [${maskPhone(senderNumber)}]: se recuperan del borrador (${restored.join(', ')})`);
          aiResult = completed;
        }
      }

      // 5.05. Protocolo anti-tóxico: insultos, amenazas o insistencia extrema fuera de política. La IA
      //       marca su respuesta con [PAUSE_AND_ALERT]: el cliente solo recibe el cierre institucional
      //       (nunca el marcador), la IA queda pausada en este chat (no gasta más tokens) y la cajera
      //       recibe la alerta en el Inbox. No se registra ningún pedido de este mensaje.
      if (extractPauseAndAlert(aiResult.responseToUser).triggered) {
        this.logger.warn(`🛑 [${restaurant.name}] Conflicto con [${maskPhone(senderNumber)}]: IA pausada y alerta al Inbox`);
        await this.escalateToHuman(restaurant.id, senderNumber, withNotice(TOXIC_CLOSE_REPLY), TOXIC_ESCALATION_REASON, {
          targetPhoneId,
          targetToken,
          isBaileys,
        });
        return;
      }

      // 5.1. Queja o reclamo ("llegó frío", "falta un producto"): el bot se pausa y lo atiende una
      //      persona desde el Inbox (con la alerta de atención); no se intenta vender ni responder con la IA
      if (aiResult.intent === 'COMPLAINT') {
        this.logger.warn(`🚨 [${restaurant.name}] Reclamo de [${maskPhone(senderNumber)}]: bot pausado, pasa a un humano`);
        await this.escalateToHuman(restaurant.id, senderNumber, withNotice(COMPLAINT_HANDOVER_REPLY), COMPLAINT_ESCALATION_REASON, {
          targetPhoneId,
          targetToken,
          isBaileys,
        });
        return;
      }

      // 5.2. "¿Cómo va mi pedido?": estado real de la BD (la IA no lo conoce y tendería a vender)
      if (aiResult.intent === 'ORDER_STATUS') {
        const statusReply = withNotice(await this.buildOrderStatusReply(restaurant.id, senderNumber));
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, statusReply, isBaileys);
        await this.recordChat(restaurant.id, senderNumber, [{ role: CHAT_ROLE_MODEL, message: statusReply }]);
        return;
      }

      // 6. Flujo de pedido / reserva con confirmación estricta.
      //    El backend decide con los datos (no solo con el flag de la IA) y calcula el total con precios de la BD.
      let finalResponse = aiResult.responseToUser;
      // Resumen (de pedido o de adición) que se envía en este turno: queda pendiente de confirmar
      let summaryShown: OrderIntent | null = null;

      // El matching de ítems y el armado del pedido nunca deben dejar al bot callado: si algo falla
      // (dato inesperado de la IA, error de BD), se responde con lo que dijo la IA o un respaldo
      try {
        // 6.A. "Agrégame una bebida" con el pedido ya registrado: se suma a ese pedido (no se crea
        //      otro desde cero ni se vuelven a cobrar los productos anteriores)
        const addOnTarget =
          aiResult.intent === 'ORDER' && aiResult.addToPreviousOrder
            ? await this.findOpenOrderForAddOn(restaurant.id, senderNumber)
            : null;
        const addOnLines = addOnTarget ? buildOrderLines(aiResult.items, menuItems) : [];

        // Quería sumar al pedido anterior, pero está pagado o tiene link de pago: va como pedido
        // nuevo. Lo que aceptó era una adición (otro total, quizá sin domicilio): se le muestra el
        // resumen del pedido nuevo y solo se registra cuando acepta ESE resumen.
        let addOnLockedNotice: string | null = null;
        if (aiResult.intent === 'ORDER' && aiResult.addToPreviousOrder && !addOnTarget) {
          const locked = await this.findLockedOrderForAddOn(restaurant.id, senderNumber);
          if (locked) {
            addOnLockedNotice = buildAddOnLockedNotice(locked.dailyNumber, locked.paid);
            const lastBotMessage = [...chatHistory].reverse().find((h) => h.role === CHAT_ROLE_MODEL)?.message ?? '';
            if (aiResult.customerConfirmed && !lastBotMessage.includes(ADD_ON_LOCKED_MARKER)) {
              aiResult = { ...aiResult, customerConfirmed: false, readyToConfirm: true };
            }
          }
        }

        const addOnShortages = addOnTarget ? lineShortages(addOnLines, menuItems) : [];
        if (addOnTarget && addOnLines.length > 0) {
          if (addOnShortages.length > 0 && (aiResult.readyToConfirm || aiResult.customerConfirmed)) {
            // Stock diario: lo que quiere agregar se agotó (o no alcanza): alternativa, sin sumar nada
            finalResponse = buildOutOfStockReply(addOnShortages, menuItems);
          } else if (aiResult.customerConfirmed) {
            const tracksStock = addOnLines.some((line) => menuItems.find((m) => m.id === line.menuItemId)?.trackStock);
            const newTotal = await this.appendItemsToOrder(addOnTarget.order, addOnLines, addOnTarget.dailyNumber, tracksStock);
            finalResponse = buildAddOnRegisteredMessage(addOnLines, addOnTarget.dailyNumber, newTotal);
          } else if (aiResult.readyToConfirm) {
            finalResponse = `${aiResult.responseToUser}\n\n${buildAddOnConfirmationMessage(addOnLines, addOnTarget.dailyNumber)}`.trim();
            summaryShown = { ...aiResult, addToPreviousOrder: true };
          }
        } else if (addOnTarget && (aiResult.readyToConfirm || aiResult.customerConfirmed)) {
          // Quiere sumar al pedido registrado, pero la IA no puso el producto: se pregunta cuál (si la IA
          // está preguntando algo, su respuesta se respeta)
          if (needsMissingDataReply(aiResult)) {
            finalResponse = `¿Qué producto quieres agregar a tu pedido ${formatDailyNumber(addOnTarget.dailyNumber)}? 😊`;
          }
        } else if (aiResult.intent === 'ORDER' || aiResult.intent === 'RESERVATION') {
          const lines = buildOrderLines(aiResult.items, menuItems);
          // Multisede: la sede que eligió el cliente (por su nombre, número o dirección)
          const chosenBranch = multiBranch ? matchBranchByName(branches, aiResult.branch) : null;
          // Pin de WhatsApp (opcional, si el cliente lo envía): queda en el pedido para el repartidor.
          // Un pin anterior a su último pedido ya se usó (no se reutiliza para un pedido nuevo).
          const hasPinInHistory = chatHistory.some((h) => h.role === CHAT_ROLE_USER && parseSharedLocation(h.message));
          const lastOrderAt = hasPinInHistory ? await this.lastOrderCreatedAt(restaurant.id, senderNumber) : null;
          // Excepción: "sí" repetido justo después de registrar; el pin sigue valiendo para que el
          // antiduplicado responda "ya está registrado" en vez de volver a pedir la ubicación
          const reconfirming =
            aiResult.customerConfirmed && lastOrderAt !== null && Date.now() - lastOrderAt.getTime() < DUPLICATE_ORDER_WINDOW_MS;
          const customerCoords = latestSharedLocation(messageText, chatHistory, { notBefore: reconfirming ? null : lastOrderAt });
          const complete = hasRequiredData(aiResult, lines, Boolean(customerCoords));
          // Domicilio/recoger no se confirman sin saber si paga en efectivo o por transferencia
          const missingPaymentMethod = complete && needsPaymentMethod(aiResult) && !aiResult.paymentMethod;
          // Con varias sedes, ningún pedido se resume ni se registra sin la sede que eligió el cliente
          const missingBranch = complete && multiBranch && !chosenBranch;
          // Domicilio manual: tarifa fija del local o pendiente (el local lo define en el Kanban y se lo
          // confirma al cliente). Sin cálculo por zonas, distancia ni geocodificación.
          const delivery = initialDeliveryFee(toPrismaOrderType(aiResult), restaurant);

          // Stock diario: un producto agotado (o más unidades de las que quedan) nunca se resume ni se
          // registra; se ofrecen 1 o 2 opciones disponibles de la misma categoría
          const shortages = lineShortages(lines, menuItems);

          if (shortages.length > 0 && (aiResult.readyToConfirm || aiResult.customerConfirmed)) {
            finalResponse = buildOutOfStockReply(shortages, menuItems);
          } else if (missingPaymentMethod && (aiResult.readyToConfirm || aiResult.customerConfirmed)) {
            // 6.0. La IA dio el pedido por listo sin el método de pago: se pregunta antes del resumen
            finalResponse = withPaymentMethodQuestion(aiResult, aiResult.responseToUser);
          } else if (missingBranch && (aiResult.readyToConfirm || aiResult.customerConfirmed)) {
            // 6.05. La IA dio el pedido por listo sin sede: en vez del resumen, las sedes con su
            //       dirección y la pregunta (la respuesta de cierre de la IA no aplica todavía)
            finalResponse = buildBranchQuestion(branches, aiResult.orderType);
          } else if (reservationSettings && isReservation(aiResult) && (aiResult.readyToConfirm || aiResult.customerConfirmed)) {
            // 6.07. Reserva de mesa: apagada, se avisa; encendida, resumen con la mesa sugerida o registro
            //       (AUTO confirma dentro del horario con mesa libre; MANUAL queda por confirmar)
            finalResponse = !reservationsOn
              ? RESERVATIONS_DISABLED_REPLY
              : await handleBotReservation(
                  this.prisma,
                  {
                    restaurant,
                    customerName: aiResult.customerName?.trim() || 'Cliente WhatsApp',
                    customerPhone: incomingMsg.from,
                    partySize: aiResult.reservation?.people ?? 1,
                    date: aiResult.reservation?.date,
                    time: aiResult.reservation?.time,
                    branch: chosenBranch ?? (branches.length === 1 ? branches[0] : null),
                    preOrder: lines.map((line) => ({
                      quantity: line.quantity,
                      name: line.name,
                      menuItemId: line.menuItemId,
                      unitPrice: line.unitPrice,
                    })),
                    confirmed: Boolean(aiResult.customerConfirmed),
                  },
                  (reservation) => this.ordersGateway.emitReservationUpdated(restaurant.id, reservation),
                );
          } else if (
            !complete &&
            aiResult.intent === 'ORDER' &&
            aiResult.orderType !== 'DINE_IN' &&
            (aiResult.readyToConfirm || aiResult.customerConfirmed) &&
            needsMissingDataReply(aiResult)
          ) {
            // 6.08. Listo o aceptado pero incompleto (ni con el borrador): se pregunta lo que falta,
            //       nunca un "te dejo el resumen" ni un "pedido registrado" sin pedido. Si la IA está
            //       preguntando algo (una recomendación, el siguiente dato), su respuesta se respeta
            finalResponse = missingOrderDataReply(aiResult, lines);
          } else if (complete && aiResult.customerConfirmed) {
            // 6.1. El cliente aceptó la confirmación: registrar el pedido (total = productos + domicilio)
            const subtotal = orderTotal(lines);
            const { deliveryFee, deliveryFeePending } = delivery;
            const total = subtotal + deliveryFee;
            const duplicate = await this.prisma.order.findFirst({
              where: {
                restaurantId: restaurant.id,
                customerPhone: incomingMsg.from,
                total,
                orderType: toPrismaOrderType(aiResult),
                status: { not: OrderStatus.CANCELLED },
                createdAt: { gte: new Date(Date.now() - DUPLICATE_ORDER_WINDOW_MS) },
              },
            });

            if (duplicate) {
              this.logger.warn(`⚠️ Confirmación duplicada de ${maskPhone(incomingMsg.from)}: pedido ${duplicate.id} ya existe`);
              const duplicateNumber = await dailyNumberOf(this.prisma, duplicate);
              finalResponse = `✅ Tu pedido ${formatDailyNumber(duplicateNumber)} ya está registrado. ¡No te preocupes, no lo duplicamos!`;
            } else {
              const isDelivery = aiResult.orderType === 'DELIVERY';
              const customer = await this.customers.safeTouch(restaurant.id, senderNumber, {
                name: aiResult.customerName,
                address: isDelivery ? aiResult.deliveryAddress : undefined,
                neighborhood: isDelivery ? aiResult.neighborhood : undefined,
              });
              // Sede que lo prepara: la que eligió el cliente; con una sola sede, esa (la principal).
              // Con sedes activas nunca queda en null (el local puede cambiarla en el Kanban)
              const branchId = resolveOrderBranchId({
                orderType: toPrismaOrderType(aiResult),
                quote: null,
                requestedBranchId: chosenBranch?.id,
                branches,
              });
              // Con productos de stock diario, el pedido y el descuento de unidades van en una transacción
              // (si otro pedido se llevó las últimas, se lanza OUT_OF_STOCK y lo atiende el catch del paso 6)
              const tracksStock = lines.some((line) => menuItems.find((m) => m.id === line.menuItemId)?.trackStock);
              let stockLevels: StockLevel[] = [];
              const createOrder = (client: Prisma.TransactionClient, reservedIds: Set<string>) => client.order.create({
                data: {
                  restaurantId: restaurant.id,
                  ...(branchId ? { branchId } : {}),
                  customerName: aiResult.customerName?.trim() || 'Cliente WhatsApp',
                  customerPhone: incomingMsg.from,
                  customerId: customer?.id,
                  channel: 'WHATSAPP',
                  orderType: toPrismaOrderType(aiResult),
                  deliveryAddress: isDelivery
                    ? aiResult.deliveryAddress?.trim() || (customerCoords ? 'Ubicación compartida por WhatsApp' : undefined)
                    : undefined,
                  // Pin del cliente (si lo envió): el repartidor va con el mapa
                  ...(isDelivery && customerCoords ? { customerLat: customerCoords.lat, customerLng: customerCoords.lng } : {}),
                  neighborhood: isDelivery ? aiResult.neighborhood?.trim() || undefined : undefined,
                  notes: buildOrderNotes(aiResult, lines),
                  subtotal,
                  deliveryFee,
                  deliveryFeePending,
                  total,
                  paymentMethod: toOrderPaymentMethod(aiResult),
                  status: OrderStatus.PENDING,
                  items: {
                    create: lines.map(({ menuItemId, quantity, unitPrice, subtotal }) => ({
                      menuItemId,
                      quantity,
                      unitPrice,
                      subtotal,
                      ...(reservedIds.has(menuItemId) ? { stockReserved: true } : {}),
                    })),
                  },
                },
                include: { items: { include: { menuItem: true } } },
              });
              const newOrder = tracksStock
                ? await this.prisma.$transaction(async (tx) => {
                    const reserved = await reserveStock(tx, restaurant.id, lines);
                    stockLevels = reserved.levels;
                    return createOrder(tx, reserved.reservedIds);
                  })
                : await createOrder(this.prisma, new Set());

              this.logger.log(`✅ Orden confirmada y guardada en BD: ${newOrder.id} (${newOrder.orderType}, $${total})`);
              // Pedido registrado: su borrador no se arrastra al siguiente
              this.orderDrafts.forget(restaurant.id, senderNumber, aiResult.items);

              // Turno del día (#07): la referencia que ven el cliente, el Kanban y el repartidor
              const dailyNumber = await dailyNumberOf(this.prisma, newOrder);

              // Emitir el evento por WebSocket al KDS (Kitchen Display System)
              this.ordersGateway.emitNewOrder(restaurant.id, { ...newOrder, dailyNumber });
              const stockAlerts = stockAlertsOf(stockLevels);
              if (stockAlerts.length > 0) this.ordersGateway.emitStockAlerts(restaurant.id, stockAlerts);

              // "Te dejo el resumen" de la IA no aplica: el pedido ya quedó registrado
              const closing = /resumen/i.test(aiResult.responseToUser ?? '') ? '' : aiResult.responseToUser;
              finalResponse = `${closing}\n\n${buildRegisteredMessage(aiResult, dailyNumber, chosenBranch?.name, deliveryFeePending)}`.trim();

              // Cobro: efectivo sin cuentas; transferencia con los datos de pago del local y el comprobante.
              // Domicilio pendiente: los datos de pago llegan con el valor del domicilio (aún no hay total).
              const paymentInstructions = deliveryFeePending ? null : buildPaymentInstructions(aiResult, restaurant.paymentDetails);
              if (paymentInstructions) finalResponse += `\n\n${paymentInstructions}`;
            }
          } else if (complete && aiResult.readyToConfirm) {
            // 6.2. Datos completos: pedir confirmación con el total exacto (aún NO se crea el pedido).
            //      La promoción BEFORE_CONFIRM va justo antes del resumen, una sola vez por conversación
            const confirmPromo = await promotionToOffer(this.prisma, promotions, 'BEFORE_CONFIRM', promotionCtx);
            finalResponse = [
              // Aún no hay pedido: si la IA dice "pedido confirmado/registrado", se omite su frase
              claimsRegistered(aiResult.responseToUser) ? null : aiResult.responseToUser,
              addOnLockedNotice,
              confirmPromo,
              buildConfirmationMessage(aiResult, lines, delivery, chosenBranch?.name),
            ]
              .filter((part) => part?.trim())
              .join('\n\n')
              .trim();
            summaryShown = aiResult;
          }
          // 6.3. Si faltan datos, la respuesta de la IA ya está pidiendo lo que falta
        }
      } catch (error: any) {
        // Las últimas unidades se las llevó otro pedido justo ahora: se ofrece una alternativa
        const soldOut = outOfStockItemsOf(error);
        if (soldOut) {
          this.logger.warn(`📦 Pedido de ${maskPhone(senderNumber)} sin stock suficiente: ${soldOut.map((s) => s.name).join(', ')}`);
          finalResponse = buildOutOfStockReply(soldOut, menuItems);
        } else {
          this.logger.error(`❌ Error armando el pedido de ${maskPhone(senderNumber)}: ${error?.message || error}`, error?.stack);
          finalResponse = aiResult.responseToUser?.trim() || AI_FALLBACK_REPLY;
        }
      }
      // Respuesta de la IA sin cambios del paso 6 (el listado por categoría pone su propia introducción)
      const aiReplyUntouched = finalResponse === aiResult.responseToUser;
      if (!finalResponse?.trim()) finalResponse = AI_FALLBACK_REPLY;
      // La IA preguntó la sede sin mostrar todas con su dirección: se agrega la lista
      if (multiBranch) finalResponse = withBranchList(finalResponse, branches);

      // 6.4. Saludo que pasó por la IA ("hola, buenas noches, ¿cómo están?"): promoción ON_GREETING
      if (aiResult.intent === 'GREETING' && aiReplyUntouched && !aiResult.menuCategory) {
        const greetingPromo = await promotionToOffer(this.prisma, promotions, 'ON_GREETING', promotionCtx);
        if (greetingPromo) finalResponse = `${finalResponse.trim()}\n\n${greetingPromo}`;
      }

      // 6.5. "¿Qué hamburguesas tienen?": listado animado de esa categoría con precios y ofertas de la BD
      //      (la IA nunca escribe precios), la promoción ON_CATEGORY si aplica y el enlace a la carta web.
      //      Si el paso 6 no cambió la respuesta, el listado trae su propia introducción: de la IA queda
      //      solo la pregunta del siguiente paso (si la hay). Si la cambió (resumen, sede...), va después.
      if (aiResult.menuCategory) {
        const match = findCategoryItems(
          menuItems.filter((item) => !isSoldOutToday(item)),
          aiResult.menuCategory,
        );
        if (match) {
          // Sin cambios del paso 6 ni lista de sedes agregada (o la IA no escribió nada)
          const untouched = aiReplyUntouched && (finalResponse === aiResult.responseToUser || !aiResult.responseToUser?.trim());
          const categoryPromo = await promotionToOffer(this.prisma, promotions, 'ON_CATEGORY', {
            ...promotionCtx,
            categories: [match.category, aiResult.menuCategory],
          });
          const listing = buildCategoryMenuMessage(match.category, match.items, menuWebUrl(restaurant), {
            promotion: categoryPromo,
            followUp: untouched ? categoryFollowUp(aiResult.responseToUser) : null,
          });
          if (listing) finalResponse = untouched ? listing : `${finalResponse.trim()}\n\n${listing}`.trim();
        }
      }

      // 6.6. Quiere escoger los platos de cada persona de su reserva: enlace al formulario web
      if (aiResult.sendReservationLink && reservationsOn && !finalResponse.includes(reserveWebUrl(restaurant))) {
        finalResponse = `${finalResponse.trim()}\n\n🍽️ Reserva tu mesa y elige lo que comerá cada persona aquí: ${reserveWebUrl(restaurant)}`;
      }

      // 7. Enviar la respuesta generada por IA al cliente vía Meta Graph API v22.0
      let pdfSent = false;
      // Carta: por defecto el enlace a la carta web en vivo. El PDF importado solo si el cliente lo
      // pide explícitamente y el local lo subió (si no, también el enlace)
      if (aiResult.sendMenuLink || aiResult.sendMenuPdf) {
        finalResponse = withMenuLink(finalResponse, menuWebUrl(restaurant));
      }
      finalResponse = withNotice(finalResponse);
      // El resumen de este turno (o ninguno) es el que un "sí" del cliente confirmará
      this.orderDrafts.setPendingSummary(restaurant.id, senderNumber, summaryShown, finalResponse);
      if (aiResult.sendMenuPdf) {
        const menuPdfPath = path.join(process.cwd(), 'uploads', 'menus', `${restaurant.id}.pdf`);
        if (fs.existsSync(menuPdfPath)) {
          try {
            const docRes = await this.sendDocumentMessage(
              targetPhoneId,
              targetToken,
              senderNumber,
              menuPdfPath,
              'Menu.pdf',
              finalResponse.slice(0, 1000),
              isBaileys,
            );
            pdfSent = !!docRes && !docRes.error;
            if (pdfSent) this.logger.log(`📄 Menú PDF enviado a ${maskPhone(senderNumber)} (caption = respuesta IA)`);
          } catch (e: any) {
            this.logger.error(`❌ Falló envío del PDF, se enviará solo texto: ${e?.message || e}`);
          }
        } else {
          this.logger.warn(`⚠️ PDF de menú no encontrado en ${menuPdfPath}, se envía el enlace al menú web.`);
        }
      }

      if (!pdfSent) {
        await this.sendTextMessage(targetPhoneId, targetToken, senderNumber, finalResponse, isBaileys);
      }

      // Guardar la respuesta del modelo en el historial de chat (con la carta en PDF si se envió)
      await this.prisma.chatHistory.create({
        data: {
          restaurantId: restaurant.id,
          customerPhone: senderNumber,
          role: 'model',
          message: finalResponse,
          ...(pdfSent
            ? { mediaType: 'document', mediaUrl: MENU_PDF_MEDIA, mediaName: 'Menu.pdf', mediaMime: 'application/pdf' }
            : {}),
        },
      });
    } catch (error: any) {
      this.logger.error(`❌ Error procesando webhook entrante de Meta: ${error?.message || error}`, error?.stack);
    }
  }
}

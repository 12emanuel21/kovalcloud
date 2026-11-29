import { randomBytes } from 'crypto';
import { Logger } from '@nestjs/common';
import { dailyNumberOf, formatDailyNumber } from '../orders/daily-number';
import { isUniqueViolation } from '../prisma/prisma-errors';
import { normalizeColombianPhone } from '../orders/phone';
import { publicAppUrl } from '../meta-whatsapp/menu-link';

/**
 * Encuesta de satisfacción disparada por el domiciliario:
 * 1. Al despachar (si el local Y el domiciliario la tienen habilitada) se crea OrderFeedback en
 *    AWAITING_DRIVER y se le pregunta al domiciliario si el cliente quiere responderla.
 * 2. El domiciliario contesta SÍ o NO (botones en Meta; texto en Baileys, también "SI #07"). Su
 *    respuesta se intercepta en el webhook: no pasa por la IA ni gasta tokens.
 * 3. Con SÍ, el CLIENTE recibe su enlace único /feedback/<token>: solo él califica (el domiciliario
 *    nunca ve ni toca la calificación).
 */
export const FEEDBACK_STATUSES = ['AWAITING_DRIVER', 'DECLINED_BY_CUSTOMER', 'SENT_TO_CUSTOMER', 'COMPLETED'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

const logger = new Logger('Encuesta');

/** Token del enlace público: 24 caracteres aleatorios (no adivinable) */
export const newFeedbackToken = () => randomBytes(18).toString('base64url');

export interface DriverSurveyReply {
  answer: 'YES' | 'NO';
  /** "SI #07": el pedido al que responde (si lleva varios en ruta) */
  dailyNumber: number | null;
  /** Botón de Meta: la encuesta exacta */
  feedbackId: string | null;
}

const BUTTON_ID = /^survey:(yes|no):([\w-]{1,64})$/;

/**
 * Respuesta del domiciliario: "SÍ", "si", "Sí ✅", "SI #07", "si 7", "NO", "no #7" o el id del botón
 * de Meta. Solo un sí/no (con número opcional): cualquier otra cosa no es una respuesta a la encuesta.
 */
export function parseDriverSurveyReply(text: string | null | undefined): DriverSurveyReply | null {
  const raw = (text ?? '').trim();
  const button = BUTTON_ID.exec(raw);
  if (button) return { answer: button[1] === 'yes' ? 'YES' : 'NO', dailyNumber: null, feedbackId: button[2] };
  const value = raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9#\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const match = /^(si|no)(?: (?:el |del )?(?:pedido |turno )?#? ?0*(\d{1,4}))?$/.exec(value) ?? /^(si|no) ?#0*(\d{1,4})$/.exec(value);
  if (!match) return null;
  return { answer: match[1] === 'si' ? 'YES' : 'NO', dailyNumber: match[2] ? Number(match[2]) : null, feedbackId: null };
}

export const surveyButtons = (feedbackId: string) => [
  { id: `survey:yes:${feedbackId}`, title: 'Sí' },
  { id: `survey:no:${feedbackId}`, title: 'No' },
];

/** Pregunta al domiciliario: con botones (Meta) o pidiendo SÍ / NO por texto (Baileys) */
export function buildDriverSurveyQuestion(dailyNumber: number, withButtons: boolean): string {
  const ref = formatDailyNumber(dailyNumber);
  const question = `📝 Al entregar el pedido *${ref}*, pregúntale al cliente si desea responder una encuesta corta de satisfacción:`;
  if (withButtons) return question;
  return `${question}\n\nResponde *SÍ* o *NO*. Si llevas varios pedidos, puedes responder *SI ${ref}* o *NO ${ref}*.`;
}

export const driverSurveySentReply = (dailyNumber: number) => `Listo, ya enviamos la encuesta al cliente del pedido ${formatDailyNumber(dailyNumber)} ✅`;
export const driverSurveyDeclinedReply = (dailyNumber: number) =>
  `Entendido, no le enviamos la encuesta al cliente del pedido ${formatDailyNumber(dailyNumber)} 👍`;
export const DRIVER_SURVEY_DISABLED_REPLY = 'Las encuestas de satisfacción están desactivadas en este momento; no se envió nada.';
export const DRIVER_SURVEY_ALREADY_HANDLED_REPLY = 'Esa encuesta ya fue gestionada. ¡Gracias!';

export const feedbackUrl = (token: string) => publicAppUrl(`/feedback/${encodeURIComponent(token)}`);

/** Mensaje al cliente con su enlace único */
export function buildCustomerSurveyMessage(input: { customerName?: string | null; restaurantName: string; dailyNumber: number; url: string }): string {
  const name = input.customerName?.trim().split(/\s+/)[0];
  return [
    `¡Hola${name ? ` ${name}` : ''}! 🙌 Gracias por tu pedido ${formatDailyNumber(input.dailyNumber)} de ${input.restaurantName}.`,
    '¿Nos cuentas cómo te fue? Califícanos de 1 a 5 ⭐ (toma 10 segundos):',
    input.url,
  ].join('\n');
}

/** Canal de WhatsApp del local (Meta con botones; Baileys solo texto) */
export interface SurveyChannel {
  sendText(to: string, text: string): Promise<unknown>;
  sendButtons?(to: string, text: string, buttons: Array<{ id: string; title: string }>): Promise<unknown>;
}

/**
 * Al despachar: crea la encuesta (una por pedido) y le pregunta al domiciliario. Requiere los DOS
 * interruptores (local y domiciliario registrado); un repartidor ocasional (sin ficha) no la ofrece.
 */
export async function startDriverSurvey(
  db: any,
  channel: SurveyChannel,
  input: {
    restaurant: { id: string; satisfactionSurveyEnabled?: boolean | null };
    order: { id: string; dailyNumber: number };
    driver: { id: string | null; phone: string; surveyEnabled?: boolean | null };
  },
): Promise<'SKIPPED' | 'SENT' | 'DUPLICATE'> {
  if (input.restaurant.satisfactionSurveyEnabled !== true || !input.driver.id || input.driver.surveyEnabled !== true) return 'SKIPPED';
  let feedback: { id: string };
  try {
    feedback = await db.orderFeedback.create({
      data: {
        orderId: input.order.id,
        restaurantId: input.restaurant.id,
        driverId: input.driver.id,
        token: newFeedbackToken(),
        status: 'AWAITING_DRIVER',
      },
      select: { id: true },
    });
  } catch (error) {
    // Un pedido tiene una sola encuesta (orderId único): no se vuelve a preguntar
    if (isUniqueViolation(error)) return 'DUPLICATE';
    throw error;
  }
  const withButtons = typeof channel.sendButtons === 'function';
  const question = buildDriverSurveyQuestion(input.order.dailyNumber, withButtons);
  if (withButtons) await channel.sendButtons!(input.driver.phone, question, surveyButtons(feedback.id));
  else await channel.sendText(input.driver.phone, question);
  return 'SENT';
}

/** Ventana en la que un "sí" repetido del domiciliario todavía se reconoce como respuesta a una encuesta */
const RECENT_SURVEY_MS = 12 * 60 * 60 * 1000;

/**
 * Respuesta del domiciliario (ya reconocida como SÍ/NO). true = interceptada (no sigue al bot).
 * Anti-manipulación: solo un número registrado como domiciliario del local, y solo sobre SUS encuestas
 * pendientes; el cliente es quien recibe el enlace y califica.
 */
export async function handleDriverSurveyReply(
  db: any,
  channel: SurveyChannel,
  input: {
    restaurant: { id: string; name: string; satisfactionSurveyEnabled?: boolean | null };
    senderPhone: string;
    reply: DriverSurveyReply;
    now?: Date;
    /** El mensaje al cliente también queda en su chat (Inbox) */
    onCustomerMessage?: (customerPhone: string, text: string) => Promise<unknown> | unknown;
  },
): Promise<boolean> {
  if (input.senderPhone.startsWith('lid:')) return false;
  const phone = input.senderPhone.replace(/\D/g, '');
  if (!phone) return false;
  const driver = await db.deliveryDriver.findFirst({
    where: { restaurantId: input.restaurant.id, phone },
    select: { id: true, surveyEnabled: true },
  });
  if (!driver) return false;

  const pending: Array<{ id: string; createdAt: Date; order: { id: string; restaurantId: string; createdAt: Date; customerName: string; customerPhone: string } }> =
    await db.orderFeedback.findMany({
      where: { restaurantId: input.restaurant.id, driverId: driver.id, status: 'AWAITING_DRIVER' },
      include: { order: { select: { id: true, restaurantId: true, createdAt: true, customerName: true, customerPhone: true } } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
  const reply = (text: string) => channel.sendText(phone, text);

  if (pending.length === 0) {
    // Un "sí" repetido tras responder: se le contesta sin pasarlo al bot de clientes
    const now = input.now ?? new Date();
    const recent = await db.orderFeedback.findFirst({
      where: { restaurantId: input.restaurant.id, driverId: driver.id, createdAt: { gte: new Date(now.getTime() - RECENT_SURVEY_MS) } },
      select: { id: true },
    });
    if (!recent) return false;
    await reply(DRIVER_SURVEY_ALREADY_HANDLED_REPLY);
    return true;
  }

  const numbered = await Promise.all(pending.map(async (feedback) => ({ feedback, dailyNumber: await dailyNumberOf(db, feedback.order) })));
  let target = numbered[0];
  if (input.reply.feedbackId) {
    const byButton = numbered.find((entry) => entry.feedback.id === input.reply.feedbackId);
    if (!byButton) {
      await reply(DRIVER_SURVEY_ALREADY_HANDLED_REPLY);
      return true;
    }
    target = byButton;
  } else if (input.reply.dailyNumber !== null) {
    const byNumber = numbered.find((entry) => entry.dailyNumber === input.reply.dailyNumber);
    if (!byNumber) {
      const open = numbered.map((entry) => formatDailyNumber(entry.dailyNumber)).join(', ');
      await reply(`No encontré una encuesta pendiente del pedido ${formatDailyNumber(input.reply.dailyNumber)}. Tienes pendientes: ${open}.`);
      return true;
    }
    target = byNumber;
  }

  // Los dos interruptores se revisan también al responder (el local pudo apagarlos entretanto)
  if (input.restaurant.satisfactionSurveyEnabled !== true || driver.surveyEnabled !== true) {
    await reply(DRIVER_SURVEY_DISABLED_REPLY);
    return true;
  }

  // Atómico: dos respuestas seguidas (o botón + texto) no envían dos encuestas
  const yes = input.reply.answer === 'YES';
  const { count } = await db.orderFeedback.updateMany({
    where: { id: target.feedback.id, status: 'AWAITING_DRIVER' },
    data: { status: yes ? 'SENT_TO_CUSTOMER' : 'DECLINED_BY_CUSTOMER' },
  });
  if (count === 0) {
    await reply(DRIVER_SURVEY_ALREADY_HANDLED_REPLY);
    return true;
  }

  if (!yes) {
    await reply(driverSurveyDeclinedReply(target.dailyNumber));
    return true;
  }
  const { token } = await db.orderFeedback.findUnique({ where: { id: target.feedback.id }, select: { token: true } });
  const customerPhone = normalizeColombianPhone(target.feedback.order.customerPhone);
  const message = buildCustomerSurveyMessage({
    customerName: target.feedback.order.customerName,
    restaurantName: input.restaurant.name,
    dailyNumber: target.dailyNumber,
    url: feedbackUrl(token),
  });
  await channel.sendText(customerPhone, message);
  try {
    await input.onCustomerMessage?.(customerPhone, message);
  } catch (error: any) {
    logger.warn(`No se pudo guardar la encuesta en el chat del cliente: ${error?.message || error}`);
  }
  await reply(driverSurveySentReply(target.dailyNumber));
  return true;
}

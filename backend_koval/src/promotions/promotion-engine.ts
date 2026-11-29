import { sameCategory } from '../meta-whatsapp/category-menu';

/**
 * Cuándo muestra el bot la promoción:
 * - ON_GREETING: al saludar.
 * - ON_CATEGORY: al listar la categoría `categoryName` ("¿qué salchipapas tienen?").
 * - BEFORE_CONFIRM: justo antes del resumen con "¿Confirmas?" del pedido.
 * En todos los casos, una sola vez por conversación.
 */
export const PROMOTION_TRIGGERS = ['ON_CATEGORY', 'BEFORE_CONFIRM', 'ON_GREETING'] as const;
export type PromotionTrigger = (typeof PROMOTION_TRIGGERS)[number];

export const PROMOTION_TITLE_MAX = 80;
export const PROMOTION_MESSAGE_MAX = 700;
/** Promociones activas que se consideran por mensaje */
const ACTIVE_PROMOTIONS_LIMIT = 20;

export interface BotPromotion {
  id: string;
  title: string;
  messageTemplate: string;
  triggerType: string;
  categoryName?: string | null;
  isActive?: boolean;
}

/** Texto de la promoción listo para WhatsApp (saltos de línea normalizados, sin espacios sobrantes) */
export function promotionText(promotion: Pick<BotPromotion, 'messageTemplate'>): string {
  return promotion.messageTemplate.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * La promoción activa que corresponde a ese momento (la más reciente primero). ON_CATEGORY solo
 * aplica si su categoría coincide con la que se está listando (o con la que dijo el cliente).
 */
export function pickPromotion(
  promotions: BotPromotion[],
  trigger: PromotionTrigger,
  categories: Array<string | null | undefined> = [],
): BotPromotion | null {
  return (
    promotions.find((promotion) => {
      if (promotion.isActive === false || promotion.triggerType !== trigger || !promotionText(promotion)) return false;
      if (trigger !== 'ON_CATEGORY') return true;
      return categories.some((category) => sameCategory(promotion.categoryName, category));
    }) ?? null
  );
}

/** Promociones activas del local. Si la consulta falla, el chat sigue sin promociones */
export async function loadActivePromotions(db: any, restaurantId: string): Promise<BotPromotion[]> {
  try {
    const rows = await db.promotion.findMany({
      where: { restaurantId, isActive: true },
      orderBy: { createdAt: 'desc' },
      take: ACTIVE_PROMOTIONS_LIMIT,
    });
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

/**
 * Desde cuándo se busca si la promoción ya se ofreció en esta conversación: el mensaje más viejo de la
 * sesión activa o, si es más antiguo, hace `sessionTtlMs` (una sesión anterior terminó con un hueco
 * mayor a ese tiempo, así que nunca entra). Nunca antes de un reinicio de contexto.
 */
export function promotionSessionStart(
  now: Date,
  sessionTtlMs: number,
  oldestActiveMessageAt: Date | null | undefined,
  lastResetAt: Date | null | undefined,
): Date {
  const ttlStart = now.getTime() - sessionTtlMs;
  const oldest = oldestActiveMessageAt ? new Date(oldestActiveMessageAt).getTime() : ttlStart;
  const start = Math.min(oldest, ttlStart);
  return new Date(lastResetAt ? Math.max(start, new Date(lastResetAt).getTime()) : start);
}

/** ¿El bot ya envió este texto promocional en la conversación? Ante un error, se asume que sí (no repetir) */
export async function wasPromotionOffered(
  db: any,
  params: { restaurantId: string; customerPhone: string; text: string; since: Date },
): Promise<boolean> {
  try {
    const found = await db.chatHistory.findFirst({
      where: {
        restaurantId: params.restaurantId,
        customerPhone: params.customerPhone,
        role: 'model',
        message: { contains: params.text },
        createdAt: { gte: params.since },
      },
      select: { id: true },
    });
    return Boolean(found);
  } catch {
    return true;
  }
}

/**
 * Texto de la promoción a mostrar en este momento, o null si no hay una que aplique o ya se ofreció
 * en esta conversación.
 */
export async function promotionToOffer(
  db: any,
  promotions: BotPromotion[],
  trigger: PromotionTrigger,
  ctx: { restaurantId: string; customerPhone: string; since: Date; categories?: Array<string | null | undefined> },
): Promise<string | null> {
  if (promotions.length === 0) return null;
  const promotion = pickPromotion(promotions, trigger, ctx.categories);
  if (!promotion) return null;
  const text = promotionText(promotion);
  const offered = await wasPromotionOffered(db, { ...ctx, text });
  return offered ? null : text;
}

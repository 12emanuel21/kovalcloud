import type { PromotionTrigger } from './promotion-engine';

export interface PromotionTemplate {
  id: string;
  name: string;
  title: string;
  triggerType: PromotionTrigger;
  /** Texto con [corchetes] donde el dueño escribe su promoción (no se guarda sin reemplazarlos) */
  messageTemplate: string;
}

/** Plantillas "gancho" listas para usar en Ajustes > Promociones (el dueño las edita) */
export const PROMOTION_TEMPLATES: PromotionTemplate[] = [
  {
    id: 'dia-de-suerte',
    name: '¡Hoy es tu día de suerte!',
    title: 'Día de suerte',
    triggerType: 'BEFORE_CONFIRM',
    messageTemplate:
      '🤩 *¡HOY ES TU DÍA DE SUERTE!* Tenemos una promoción especial preparada para ti: [describe la promo, ej. Salchipapa + Gaseosa GRATIS]. Es solo para quienes nos escriben por aquí 😉 Si la quieres, dime "con la promo" y la añadimos antes de confirmar.',
  },
  {
    id: 'promo-categoria',
    name: 'Promo exclusiva de la categoría',
    title: 'Promo de la categoría',
    triggerType: 'ON_CATEGORY',
    messageTemplate:
      '🔥 *¡PROMO EXCLUSIVA!* Solo por hoy: [describe la promo, ej. 3x2 en Perros Express]. ¡Aprovéchala antes de que se acabe! 😋',
  },
  {
    id: 'bienvenida-vip',
    name: 'Bienvenida VIP',
    title: 'Bienvenida VIP',
    triggerType: 'ON_GREETING',
    messageTemplate:
      '🎉 *¡Qué alegría tenerte por aquí!* Hoy tenemos algo especial para ti: [describe la promo]. Pídela por este chat y te la preparamos con todo el cariño 💛',
  },
  {
    id: 'ultimo-empujon',
    name: 'Antes de confirmar',
    title: 'Antojo extra',
    triggerType: 'BEFORE_CONFIRM',
    messageTemplate:
      '🎁 *¡Espera, antes de confirmar!* Por ser cliente especial puedes llevar [producto o combo] por solo [precio]. ¿Lo añadimos a tu pedido?',
  },
];

/** Texto pendiente de completar: "[describe la promo]" */
export const PROMOTION_PLACEHOLDER = /\[[^\]\n]{1,80}\]/;

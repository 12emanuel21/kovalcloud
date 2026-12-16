import { availableDrinks, buildRecommendationRule, buildWaiterSystemPrompt, menuHasDrinks } from './prompts/waiter.prompt';

/**
 * El bot no menciona ni sugiere bebidas en un local que no tiene ninguna disponible hoy (no las vende,
 * están inactivas —no llegan al INVENTARIO— o se agotaron por stock diario). Con bebidas, solo nombra
 * las que existen en su carta.
 */
const line = (id: string, category: string, name: string, extra = '') =>
  `ID: ${id} | Categoría: ${category} | Nombre: ${name} | Precio: 10000${extra}`;

const FOOD = [
  line('1', 'Hamburguesas', 'Miami Burger Especial', ' | Descripción: con papas y gaseosa en combo'),
  line('2', 'Perros', 'Perro Sencillo', ' | Descripción: con aguacate'),
  line('3', 'Acompañamientos', 'Papas Francesas'),
].join('\n');
const SOLD_OUT_DRINKS = `${FOOD}\n${line('4', 'Bebidas', 'Limonada Natural', ' | AGOTADO HOY')}\n${line('5', 'Bebidas', 'Gaseosa 400 ml', ' | AGOTADO HOY')}`;
const WITH_DRINKS = `${FOOD}\n${line('6', 'Bebidas', 'Limonada de Coco')}\n${line('7', 'Bebidas', 'Gaseosa 400 ml', ' | AGOTADO HOY')}`;

const prompt = (menu: string, extra: Partial<Parameters<typeof buildWaiterSystemPrompt>[0]> = {}) =>
  buildWaiterSystemPrompt({ restaurantName: 'Local', dayPart: 'noche', menu, ...extra });
/** Reglas del prompt sin el INVENTARIO (que sí trae los productos del local) */
const rulesOf = (text: string) => text.slice(0, text.indexOf('## INVENTARIO'));
const AUTO = { mode: 'AUTO' as const, recommended: [] };
const OFF = { mode: 'OFF' as const, recommended: [] };

describe('Bebidas disponibles hoy en el INVENTARIO', () => {
  it('solo cuentan la categoría y el nombre: la descripción de un combo no es una bebida a la venta', () => {
    expect(availableDrinks(FOOD)).toEqual([]);
    expect(menuHasDrinks(FOOD)).toBe(false);
  });

  it('las bebidas agotadas hoy (stock diario) no cuentan', () => {
    expect(availableDrinks(SOLD_OUT_DRINKS)).toEqual([]);
    expect(availableDrinks(WITH_DRINKS)).toEqual(['Limonada de Coco']);
  });
});

describe('Restaurante SIN bebidas disponibles', () => {
  for (const [label, menu] of [
    ['no vende bebidas', FOOD],
    ['todas agotadas hoy', SOLD_OUT_DRINKS],
  ] as const) {
    describe(label, () => {
      const rules = rulesOf(prompt(menu, { recommendation: AUTO }));

      it('activa la restricción explícita y estricta', () => {
        expect(rules).toContain('RESTRICCIÓN ESTRICTA: ESTE LOCAL NO TIENE BEBIDAS DISPONIBLES EN EL INVENTARIO');
        expect(rules).toContain('Bajo ninguna circunstancia menciones, ofrezcas, sugieras ni preguntes por bebidas');
      });

      it('ninguna regla ni ejemplo invita a ofrecer una bebida', () => {
        expect(rules).not.toContain('¿Deseas agregar alguna bebida');
        expect(rules).not.toMatch(/pregunta (abierta )?de (la )?bebida/i);
        expect(rules).not.toMatch(/gaseosa de marca|Coca-Cola|agrégame una gaseosa|muéstrame las bebidas|el combo ya trae bebida/i);
        expect(rules).not.toContain('🥤');
      });

      it('sin nada que sugerir, sigue con el pedido sin forzar sugerencias', () => {
        expect(rules).toContain('Si no hay nada que sugerir, no fuerces sugerencias: sigue con el pedido.');
        expect(rules).toContain('Si no hay nada en el INVENTARIO que combine, o ya viene incluido en el plato, no sugieras nada');
        expect(buildRecommendationRule(OFF, false)).toContain('No sugieras nada: sigue con el siguiente paso del pedido.');
        expect(buildRecommendationRule(OFF, false)).not.toMatch(/bebida/i);
      });
    });
  }
});

describe('Restaurante CON bebidas disponibles', () => {
  const full = prompt(WITH_DRINKS, { recommendation: AUTO });
  const rules = rulesOf(full);

  it('no activa la restricción y mantiene la pregunta abierta de bebida', () => {
    expect(rules).not.toContain('NO TIENE BEBIDAS');
    expect(rules).toContain('"¿Deseas agregar alguna bebida para acompañar?"');
  });

  it('solo puede nombrar bebidas que existen en su INVENTARIO, nunca inventadas', () => {
    expect(rules).toContain('nombra SOLO bebidas que estén en el INVENTARIO (sin "AGOTADO HOY"), por su nombre exacto: nunca inventes marcas, sabores, tamaños ni categorías.');
    expect(rules).toContain('NUNCA sugieras por iniciativa propia una bebida ni otro producto específico por su nombre');
    // Las reglas no traen nombres de la carta: las bebidas reales solo están en el INVENTARIO
    expect(rules).not.toContain('Limonada de Coco');
    expect(full.slice(full.indexOf('## INVENTARIO'))).toContain('Limonada de Coco');
  });

  it('el dato explícito hasDrinks manda sobre la detección', () => {
    expect(prompt(WITH_DRINKS, { hasDrinks: false })).toContain('RESTRICCIÓN ESTRICTA');
  });
});

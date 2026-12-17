# Roadmap técnico: Inventario + Caja Rápida + Reportes + Multi-sede

> Especificación aterrizada al código de KobePOS a 2026-12-17 (rama `main`, commit `81837e7`).
> Se ejecuta por fases en entorno local antes de tocar el VPS. Este documento no cambia código.

---

## 1. Objetivo comercial y exclusiones estrictas

**Objetivo**

1. **Plan de entrada sin WhatsApp** ("Caja"): Caja rápida PWA + Inventario con Kárdex + Reportes/gráficos
   + carta QR opcional. Para restaurantes y negocios pequeños que hoy no necesitan chatbot. No consume
   Gemini ni Baileys/Meta, así que su costo marginal es casi cero.
2. **Base limpia multi-sede:** precio, horario, disponibilidad e inventario independientes por local,
   heredando del catálogo de la marca cuando la sede no sobreescribe nada.

**Fuera de alcance (explícito)**

- Recetas / insumos / BOM por gramos o mililitros. El inventario es **por producto vendible o porción**
  (`MenuItem`), nada más.
- Facturación electrónica DIAN, órdenes de compra a proveedores, traslados entre sedes con flujo de
  aprobación, contabilidad. (Un traslado se registra como dos `ADJUSTMENT` con nota.)
- Modo offline de la caja (la PWA requiere conexión; el service worker solo cachea el shell).

---

## 2. Arquitectura de datos (aterrizada al `schema.prisma` actual)

### 2.1 Qué existe hoy

| Concepto pedido | Existe hoy | Observación |
|---|---|---|
| Producto | `MenuItem` (no hay modelo `Product`) | `price`, `isAvailable`, `deletedAt` (borrado lógico), `categoryId` |
| Stock diario | `MenuItem.trackStock`, `stockQuantity`, `lowStockThreshold` | Descuento atómico ya resuelto en `backend_koval/src/menu-items/stock.ts` (`reserveStock` = `updateMany ... where stockQuantity >= qty`; `releaseStock` idempotente vía `OrderItem.stockReserved`). **Sin historial**: no se sabe por qué cambió una cantidad. Stock **por marca**, no por sede. |
| Sedes | `Branch` (`isMain`, `isActive`, coordenadas, tarifas de domicilio propias) | Ya enlazado a `Order`, `DeliveryZone`, `RestaurantTable`, `Reservation`, `DeliveryDriver`, `User` (KDS por sede). **No** tiene horario, precios ni stock. Restaurantes sin sedes = 0 filas. |
| Sede por defecto | `Branch.isMain` | Equivale al `isDefault` pedido: **no se crea campo nuevo**, se reutiliza `isMain`. |
| `Order.branchId` | Sí (`String?`, `onDelete: SetNull`) | Lo llena `resolveOrderBranchId` (`branches/branch-routing.ts`) en web y WhatsApp; `null` si el restaurante no tiene sedes. |
| `Order.channel` | Sí, `String? @default("WEB_MENU")` | Valores reales en código: `WEB_MENU`, `WEB`, `WHATSAPP`, `META`. |
| `Order.paymentMethod` | Sí, `String?` | Valores reales: `CASH`, `TRANSFERENCIA`, `NEQUI`, `DAVIPLATA`, `CARD`, `PSE` (Wompi). |
| Pago | `paymentStatus` (`PENDING/PAID/FAILED/CANCELLED`), `paymentReference`, `wompiTransactionId` | Sirve tal cual para la caja (`PAID` inmediato). |
| Costo | No existe | Falta en `MenuItem` y en `OrderItem`. |
| Roles | `enum Role { SUPERADMIN, OWNER, KITCHEN }` | **No hay rol de caja/mostrador.** |
| Planes | `Restaurant.planTier` (`PLUS/PRO/CUSTOM`) + `enabledFeatures Json?` | `backend_koval/src/plans/plan-features.ts`. Features: `multiBranch, stockTracking, reservations, promotions, satisfactionSurvey, pdfTickets, analytics`. **No hay feature de WhatsApp.** |
| Horarios | `Restaurant.businessHours Json?` + `isTemporarilyClosed` | Solo por marca. |
| Socket.IO | Salas `restaurant_<id>`, cocina por marca y `branchKitchenRoom(restaurantId, branchId)` | `orders/orders.gateway.ts`; ya existe evento de alertas de stock. |

### 2.2 Cambios propuestos a Prisma

Principio: **migraciones solo aditivas** (columnas nullable o con default, tablas nuevas). Nada se
renombra ni se borra hasta una migración de limpieza posterior a la Fase 3. Las migraciones se crean
en local con `prisma migrate dev --create-only` contra la BD **local** del laboratorio y se revisa el SQL
a mano; en producción solo `migrate deploy` (regla 2 del `CLAUDE.md`).

#### a) Sede por defecto garantizada (`Branch.isMain`)

```prisma
model Branch {
  // ... campos actuales
  // Horario propio de la sede (mismo formato que Restaurant.businessHours); null = el de la marca
  businessHours       Json?
  isTemporarilyClosed Boolean @default(false)

  branchProducts     BranchProduct[]
  inventoryMovements InventoryMovement[]
}
```

- Invariante nueva: **todo restaurante tiene exactamente una `Branch` con `isMain = true` e `isActive = true`.**
  Se garantiza en código (`RestaurantsService.create` crea la sede principal en la misma transacción;
  `BranchesService` impide desactivar/borrar la principal sin promover otra).
- Índice único parcial (SQL manual en la migración, Prisma no lo expresa):
  `CREATE UNIQUE INDEX "Branch_one_main_per_restaurant" ON "Branch"("restaurantId") WHERE "isMain";`
  Antes de crearlo, la migración corrige datos: si un restaurante tiene varias `isMain`, deja la más antigua.

**Backfill seguro (en la misma migración SQL, idempotente):**

1. Restaurantes con sedes pero ninguna `isMain`: marcar como principal la activa más antigua.
2. Restaurantes con **0 sedes**: `INSERT` de una sede `name = 'Sede principal'`,
   `address = COALESCE(r.address, '')`, `latitude/longitude` copiados de `Restaurant`, `isMain = true`.
3. **No** se reescriben pedidos históricos (`Order.branchId` null se queda null). Los reportes tratan
   `branchId IS NULL` como la sede principal (`COALESCE(o."branchId", main.id)`).

Por qué no rompe nada: con 1 sede activa el bot no pregunta sede (`multiBranch = branches.length > 1`
en `meta-whatsapp.service.ts`) y la carta no muestra selector; `resolveOrderBranchId` empieza a llenar
`branchId` con la principal; el KDS de cuentas `KITCHEN` con `branchId = null` sigue viendo todo.
Riesgo a verificar en el laboratorio: lógica que hoy cambie de comportamiento por "tener sedes" en vez de
"tener 2+ sedes" (domicilio por distancia toma coordenadas de la sede: por eso se copian las del restaurante).

#### b) `BranchProduct` (herencia con sobreescritura)

```prisma
model BranchProduct {
  id           String     @id @default(uuid())
  // Denormalizado para filtrar por tenant sin join (regla 1)
  restaurantId String
  restaurant   Restaurant @relation(fields: [restaurantId], references: [id], onDelete: Cascade)
  branchId     String
  branch       Branch     @relation(fields: [branchId], references: [id], onDelete: Cascade)
  menuItemId   String
  menuItem     MenuItem   @relation(fields: [menuItemId], references: [id], onDelete: Cascade)

  priceOverride Float?   // null = MenuItem.price
  costOverride  Float?   // null = MenuItem.cost
  isAvailable   Boolean  @default(true)  // AND con MenuItem.isAvailable
  trackStock    Boolean  @default(false)
  stockCurrent  Int      @default(0)
  stockMin      Int      @default(3)     // alerta de stock mínimo (reemplaza lowStockThreshold)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([branchId, menuItemId])
  @@index([restaurantId, branchId])
}
```

Y en `MenuItem`: `cost Float?` (costo base del catálogo) + relaciones `branchProducts`, `inventoryMovements`.

Reglas:
- **Fila perezosa:** si no existe `BranchProduct` para (sede, producto), la sede hereda todo y el stock es
  ilimitado. Solo se crea al sobreescribir algo o activar `trackStock`.
- Precio efectivo = `priceOverride ?? MenuItem.price`; disponible = `MenuItem.isAvailable && (bp?.isAvailable ?? true) && !(bp?.trackStock && bp.stockCurrent <= 0)`.
  Una función pura `effectiveProduct(menuItem, bp)` en `menu-items/` la usan carta, caja, bot y pedidos.
- **Fuente de verdad del stock:** desde la Fase 1 es `BranchProduct`. La migración copia
  `MenuItem.trackStock/stockQuantity/lowStockThreshold` a la `BranchProduct` de la sede principal
  (`INSERT ... SELECT ... WHERE "trackStock"`). Las columnas de `MenuItem` quedan como legado de solo
  lectura (no se borran hasta la limpieza post-Fase 3). Nada de doble escritura.

#### c) `InventoryMovement` (Kárdex)

```prisma
enum InventoryMovementType {
  SALE
  RESTOCK
  WASTE
  ADJUSTMENT
  CANCEL_RETURN
}

model InventoryMovement {
  id           String                @id @default(uuid())
  restaurantId String
  restaurant   Restaurant            @relation(fields: [restaurantId], references: [id], onDelete: Cascade)
  branchId     String
  branch       Branch                @relation(fields: [branchId], references: [id], onDelete: Cascade)
  menuItemId   String
  menuItem     MenuItem              @relation(fields: [menuItemId], references: [id])
  type         InventoryMovementType
  delta        Int                   // negativo en SALE/WASTE
  stockBefore  Int
  stockAfter   Int
  orderId      String?
  order        Order?                @relation(fields: [orderId], references: [id], onDelete: SetNull)
  userId       String?               // null = sistema (bot, carta web)
  user         User?                 @relation(fields: [userId], references: [id], onDelete: SetNull)
  note         String?               @db.VarChar(300)
  createdAt    DateTime              @default(now())

  @@index([restaurantId, branchId, createdAt])
  @@index([restaurantId, menuItemId, createdAt])
  @@index([orderId])
}
```

- `menuItemId` sin cascade (igual que `OrderItem`): el historial sobrevive al borrado lógico del producto.
- Solo se escriben movimientos para productos con `trackStock`. Sin `trackStock` no hay Kárdex.
- **Descuento atómico:** `reserveStock`/`releaseStock` (`menu-items/stock.ts`) se reescriben para operar
  sobre `BranchProduct` con la firma `(tx, restaurantId, branchId, lines, ctx: { orderId?, userId?, type })`.
  Cada línea, dentro de la transacción del pedido:
  ```sql
  UPDATE "BranchProduct" SET "stockCurrent" = "stockCurrent" - $qty, "updatedAt" = now()
  WHERE "branchId" = $b AND "menuItemId" = $m AND "restaurantId" = $r
    AND "trackStock" AND "stockCurrent" >= $qty
  RETURNING "stockCurrent";
  ```
  (`$queryRaw` tipado: el `RETURNING` da `stockAfter` exacto y `stockBefore = stockAfter + qty` sin
  carrera). Si devuelve 0 filas → faltante → `outOfStockError` (se mantiene el contrato 409
  `OUT_OF_STOCK` que ya consumen carta y bot). Luego `inventoryMovement.createMany` en la misma `tx`.
- Ajustes manuales (`RESTOCK`, `WASTE`, `ADJUSTMENT`): mismo patrón; `WASTE` no deja bajar de 0;
  `ADJUSTMENT` fija conteo físico (delta = nuevo − actual, con `SELECT ... FOR UPDATE`).
- `CANCEL_RETURN`: `releaseStock` conserva la idempotencia de `OrderItem.stockReserved`.
- **Cambio de sede de un pedido** (`PATCH /orders/:id` con `branchId`, `orders.service.ts` ~L817): si
  reservó stock, en la misma `tx` devolver en la sede vieja (`CANCEL_RETURN`, nota "traslado") y
  descontar en la nueva (`SALE`); si la nueva no tiene stock → 409 y no se mueve.

#### d) `Order` / `OrderItem` / `Role`

```prisma
enum Role {
  SUPERADMIN
  OWNER
  KITCHEN
  CASHIER   // nuevo: caja/mostrador. Ve /caja y, opcionalmente, pedidos
}

model Order {
  // branchId, channel, paymentMethod: YA EXISTEN, no se tocan como columnas
  createdByUserId String?   // cajero que cobró (null = cliente por web/bot)
  createdBy       User?     @relation("OrderCreatedBy", fields: [createdByUserId], references: [id], onDelete: SetNull)
  cashReceived    Float?    // efectivo entregado por el cliente (la devuelta = cashReceived - total)
  paidAt          DateTime? // momento del cobro: base del cuadre de caja
  @@index([restaurantId, createdAt])
  @@index([restaurantId, branchId, paidAt])
}

model OrderItem {
  unitCost Float?   // snapshot de costOverride ?? MenuItem.cost al vender (null = sin costo cargado)
}
```

- `channel` y `paymentMethod` **siguen como `String`** (convertirlos a enum Prisma rompería filas con
  `WEB_MENU`, `META`, `TRANSFERENCIA`, `NEQUI`...). Se definen constantes TS en `orders/order-taxonomy.ts`:
  - `ORDER_CHANNELS = ['POS_MANUAL','QR_TABLE','WHATSAPP','WEB']` para lo nuevo, y
    `normalizeChannel()` para reportes: `WEB_MENU`/`WEB` + `tableNumber` → `QR_TABLE`, sin mesa → `WEB`; `META` → `WHATSAPP`.
  - `PAYMENT_METHODS = ['CASH','TRANSFER','CARD','WOMPI']` y `normalizePaymentMethod()`:
    `TRANSFERENCIA/NEQUI/DAVIPLATA` → `TRANSFER`; con `paymentReference`/`wompiTransactionId` → `WOMPI`; `PSE` → `WOMPI`.
  - La caja escribe ya los valores normalizados. Se validan con `class-validator` (`@IsIn`).
- `ALTER TYPE "Role" ADD VALUE 'CASHIER'` es aditivo y seguro en Postgres 15. Hay que actualizar
  `frontend_koval/src/lib/roles.ts` (`UserRole`, `homePathForRole('CASHIER') = '/caja'`) y los `@Roles` que
  correspondan. `CASHIER` hereda `User.branchId` (como `KITCHEN`): si lo tiene, la caja queda fija en esa sede.

#### e) Plan sin WhatsApp

- `plan-features.ts` (backend y su espejo `frontend_koval/src/lib/plan-features.ts`): nueva feature
  **`whatsappBot`** (camelCase como las demás; equivale al `whatsapp_bot` pedido) y nueva feature
  **`posCash`** (caja rápida).
- Nuevo tier `CAJA` en `PLAN_TIERS`: `{ whatsappBot: false, posCash: true, stockTracking: true, analytics: true, pdfTickets: true, resto: false }`.
  `PLUS` y `PRO` → `whatsappBot: true`. `resolvePlanTier` sigue cayendo a `PRO` ante valores raros, así que
  **el espejo del frontend debe desplegarse junto con el backend** o un local `CAJA` vería todo.
- No requiere migración: `planTier` es `String` y `enabledFeatures` es `Json`.

---

## 3. Fase 1: Caja Rápida PWA (`/caja`) + Kárdex + Modo sin WhatsApp

### 3.1 Backend (`backend_koval/`)

Orden: migración aditiva → `stock.ts` sobre `BranchProduct` + Kárdex → adaptar todos los puntos que hoy
llaman `reserveStock/releaseStock` (`orders/orders.service.ts`, `meta-whatsapp/meta-whatsapp.service.ts`,
`meta-whatsapp/stock-replies.ts`, `menu-items/menu-items.controller.ts`, `menu-items/stock-view.ts`) →
módulo `pos` → módulo `inventory`.

**Módulo `pos/`** (todas las rutas: `@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)`,
`@Roles(OWNER, CASHIER, SUPERADMIN)`, `@RequiresFeature('posCash')`):

| Ruta | Descripción |
|---|---|
| `GET /pos/catalog?branchId=` | Categorías + productos efectivos de la sede (precio, disponible, `stockCurrent` si `trackStock`). |
| `POST /pos/orders` | `{ branchId?, items: [{ menuItemId, quantity }], paymentMethod, cashReceived?, orderType?, tableNumber?, notes? }` |

- **Tenant:** `restaurantId` sale **siempre** de `req.user.restaurantId` (regla 1); no hay `restaurantId`
  en ruta ni body, así que no se usa `TenantGuard` (que lo exige en params/query/body) sino el JWT directo.
  SUPERADMIN solo en modo impersonación con el restaurante del token de impersonación.
- **Sede:** si `user.branchId` existe, se ignora el del body. Si no, el `branchId` del body se valida con
  `branch.findFirst({ where: { id, restaurantId: user.restaurantId, isActive: true } })`; ausente → sede principal.
- **Precios:** jamás del cliente. Se recalculan con `effectiveProduct()`; `unitCost` se congela en `OrderItem`.
- **Transacción única:** crear `Order` (`channel: 'POS_MANUAL'`, `paymentStatus: 'PAID'`, `paidAt: now()`,
  `status: CONFIRMED`, `orderType: TAKEAWAY` por defecto, `customerName: 'Venta mostrador'`,
  `customerPhone: ''`, `createdByUserId`) + `reserveStock(... type: SALE, orderId, userId)`.
  `CASH` exige `cashReceived >= total`. Después del commit: `ordersGateway` emite `new_order` (cocina por
  sede, solo si el pedido tiene ítems que van a cocina — en Fase 1, siempre; flag por categoría queda para
  después) y las alertas de stock bajo que ya existen.
- Idempotencia: header `Idempotency-Key` (uuid generado en el cliente al abrir el modal) guardado en Redis
  60 s para que un doble toque en **Cobrar** no cree dos ventas.
- Topes: reutilizar los topes de pedido existentes (commit `a209268`).

**Módulo `inventory/`** (`@Roles(OWNER, SUPERADMIN)` + `CASHIER` solo lectura y `RESTOCK`;
`@RequiresFeature('stockTracking')`):

| Ruta | Descripción |
|---|---|
| `GET /inventory?branchId=` | Productos con `trackStock`, `stockCurrent`, `stockMin`, estado (OK/bajo/agotado). |
| `POST /inventory/movements` | `{ branchId, menuItemId, type: RESTOCK\|WASTE\|ADJUSTMENT, quantity, note }` (nota obligatoria en `WASTE`/`ADJUSTMENT`). |
| `PATCH /inventory/:menuItemId` | `{ branchId, trackStock?, stockMin?, priceOverride?, costOverride?, isAvailable? }` (upsert de `BranchProduct`). |
| `GET /inventory/movements?branchId=&menuItemId=&type=&from=&to=&cursor=` | Kárdex paginado por cursor. |

**Gate de WhatsApp en backend** (no basta con ocultar el menú):
- `meta-whatsapp.service.ts`: si `!hasFeature(restaurant, 'whatsappBot')`, no llamar a Gemini ni
  responder (log sin datos personales). Lo mismo en el webhook de Baileys.
- Endpoints de chats (`chats/`) y conexión (`whatsapp-gateway/`, QR): `@RequiresFeature('whatsappBot')`.

### 3.2 Frontend (`frontend_koval/`)

Patrón a replicar: `src/app/kitchen/layout.tsx` (fuera del layout del dashboard, solo `ThemeProvider` +
`.koval-dashboard`) y `kitchen/[restaurantId]/page.tsx` (cliente, `localStorage.koval_token`, Socket.IO con
`auth.token` y `join_restaurant`, `logout()` en `unauthorized`).

Diferencias obligatorias frente al KDS:
- **Ruta sin UUID:** `src/app/caja/page.tsx` (no `/caja/[restaurantId]`). El restaurante y la sede salen
  del perfil (`useAuth`). El KDS hoy pone el `restaurantId` en la URL y pasa `?restaurantId=` a la API;
  la caja no lo hace.
- **Guardia de cliente:** sin token o rol fuera de `OWNER/CASHIER/SUPERADMIN(impersonando)` → `/login`.
  Plan sin `posCash` → pantalla "Tu plan no incluye la Caja". (La autorización real es la del backend.)
- **Volver al panel:** ícono discreto arriba a la izquierda, visible solo si
  `canAccessDashboardPath(role, '/dashboard')` (un `CASHIER` puro no lo ve).

**Flujo en 3 toques:**
1. Pestañas de categorías (scroll horizontal) + grilla de tarjetas grandes (nombre, precio, badge de stock).
   Agotado = tarjeta gris no clicable. Toque = +1 al carrito; mantener pulsado = cantidad.
2. Barra inferior fija: nº de ítems, total y botón **Cobrar**. Toque en la barra abre el detalle editable.
3. Modal de cobro: `Efectivo` (teclado numérico + atajos de billetes, calcula **devuelta** en vivo),
   `Transferencia/Nequi`, `Tarjeta`. Confirmar → `POST /pos/orders` → toast "Venta #123" y carrito limpio.
   Error 409 `OUT_OF_STOCK` → marcar los productos afectados y no limpiar el carrito.

Stock en vivo: escuchar `product_low_stock` / `product_out_of_stock` que ya emite `emitStockAlerts` en `orders.gateway.ts` (extenderlo con `branchId`
y `stockCurrent`) y además refrescar el catálogo al volver a primer plano (`visibilitychange`).

**PWA:**
- `src/app/manifest.ts` (convención de metadata de Next; leer docs de Next 16 antes, ver
  `frontend_koval/CLAUDE.md`) con `name: 'KobePOS Caja'`, `start_url: '/caja'`, `scope: '/caja'`,
  `display: 'standalone'`, `orientation: 'portrait'`, íconos 192/512 + `maskable` generados desde
  `public/logo-kobepos.png`. iOS: `apple-icon.png` ya existe en `src/app/`; añadir
  `appleWebApp: { capable: true, title: 'Caja' }` en el `metadata` del layout de `/caja`.
- Service worker mínimo (solo shell estático, **nunca** cachear `/api/`). nginx ya sirve `/` al frontend;
  verificar que `manifest.webmanifest` y `sw.js` salen con el `Content-Type` correcto.

**Inventario en el Dashboard** (`src/app/dashboard/inventory/`), item de menú con `feature: 'stockTracking'`:
- Tabla por sede (selector si hay 2+): producto, stock, mínimo, estado; acciones rápidas **+ Entrada**,
  **Merma**, **Ajuste** (modal con cantidad y nota).
- Banner de alertas de stock mínimo.
- Pestaña **Movimientos**: Kárdex filtrable por fecha, producto, tipo y usuario.
- El control de stock que hoy vive en Gestión de Menú (`update-stock.dto.ts`) pasa a escribir
  `BranchProduct` de la sede seleccionada (o principal).

**Modo sin WhatsApp:** en `src/components/layout/navigation.ts`, añadir `feature: 'whatsappBot'` a
`Chats` (`/dashboard/chats`) y `WhatsApp API` (`/dashboard/whatsapp`); añadir `Caja` (`/caja`,
`feature: 'posCash'`). `getNavItems` ya filtra por feature. Revisar que `dashboard/page.tsx` y
`settings/WhatsAppConnectionCard.tsx` no muestren tarjetas de WhatsApp sin la feature, y que el contador
de chats no lectos no abra socket de chats.

### 3.3 Criterio de terminado de Fase 1
- Venta en caja → 1 `Order` `POS_MANUAL` `PAID` + N `InventoryMovement` `SALE` con `stockBefore/After` cuadrando.
- Dos cajas vendiendo la última unidad a la vez → una gana, la otra recibe 409.
- Cancelar la venta → `CANCEL_RETURN` una sola vez.
- Restaurante `CAJA` no ve Chats/WhatsApp y su webhook no llama a Gemini.
- Tests en verde (backend jest + tsc, frontend tsc + build).

---

## 4. Fase 2: Reportes y Gráficos

Base: `GET /orders/metrics` ya existe con `@RequiresFeature('analytics')` y `orders-export.ts` ya genera
Excel. Se crea `reports/` con endpoints `GET /reports/<nombre>?branchId=&from=&to=` (tenant del JWT,
`@RequiresFeature('analytics')`, `@Roles(OWNER, SUPERADMIN)`), consultas agregadas en SQL
(`$queryRaw` con `restaurantId` siempre parametrizado) y zona horaria `America/Bogota` para "día".

| Reporte | Fuente | Detalle |
|---|---|---|
| Cuadre de caja diario | `Order.paidAt`, `normalizePaymentMethod()`, `total`, `cashReceived`, `createdByUserId` | Totales por método (efectivo vs. transferencias vs. tarjeta vs. Wompi), por cajero y por sede; excluye `CANCELLED`. |
| Ventas por fecha / hora pico | `Order.createdAt`, `total` | Serie diaria + heatmap día×hora. |
| Top platos | `OrderItem` (`quantity`, `subtotal`, `unitCost`) | Unidades, ingreso y margen (`subtotal − unitCost×qty`, solo si hay costo). |
| Rotación y mermas | `InventoryMovement` | Vendido vs. repuesto vs. merma por producto; % merma; productos con quiebre de stock. |
| Comparativo por sede | `COALESCE(Order.branchId, sedePrincipal)` | Ventas, ticket promedio, canal, merma. Solo con `multiBranch`. |
| Por canal | `normalizeChannel()` | POS vs. QR vs. WhatsApp vs. Web. |

- Índices de la Fase 1 (`[restaurantId, createdAt]`, `[restaurantId, branchId, paidAt]`, Kárdex) cubren estas consultas.
- Exportación: Excel reutilizando el generador de `orders-export.ts`; PDF reutilizando el generador de
  comprobantes (`pdfTickets`). Las exportaciones no incluyen teléfono ni dirección del cliente.
- Frontend: `src/app/dashboard/reports/` con selector de rango y sede. Antes de dibujar gráficos, seguir
  la guía de visualización del equipo (paleta consistente claro/oscuro).
- Opcional (si el cuadre lo pide): `CashSession` (apertura con base, cierre con conteo físico y diferencia).
  No se modela en Fase 1 para no frenar la caja.

---

## 5. Fase 3: Multi-sede en Carta Web (`/menu/[slug]`) y Bot de WhatsApp

Requisito: feature `multiBranch` y 2+ sedes activas. Con 1 sede todo se comporta como hoy.

### 5.1 Carta web

Hoy `MenuView.tsx` solo recibe `restaurant`, `tableNumber` y `returnedOrderId`; la carta no usa sedes
(solo `reserve/ReserveForm.tsx`).

- Backend: el endpoint público de carta acepta `?sede=<branchId>` y devuelve productos con
  `effectiveProduct()` de esa sede, horario de la sede (`Branch.businessHours ?? Restaurant.businessHours`)
  y la lista pública de sedes (`id`, `name`, `address`; nada más). `branchId` inválido o de otro
  restaurante → sede principal. `POST /orders` público recalcula precio y stock con la sede del pedido
  (ya llega `branchId`, `orders.service.ts` ~L114) y valida que la sede sea del restaurante.
- Mesa QR: si llega `?table=`, la sede sale de `RestaurantTable.branchId` (no se pregunta).
- UI:
  - Selector fijo en la barra superior `Sede X ▾`.
  - Modal de 1 toque **solo** si no hay `?sede=`, ni `?table=`, ni `localStorage['kobepos:sede:<slug>']`.
  - Al cambiar de sede: recalcular carrito contra el nuevo catálogo; avisar línea por línea
    ("El precio de X cambió a $…", "Y no está disponible en esta sede") y quitar lo agotado solo tras
    confirmación del cliente.
  - Persistir la elección en `localStorage` por `slug`.

### 5.2 Bot de WhatsApp

Estado actual (`meta-whatsapp.service.ts`): el menú del prompt sale de
`menuItem.findMany({ where: { isAvailable: true, deletedAt: null, restaurantId } })` **a nivel marca**;
las sedes (`activeBranchesOf`) se pasan a la IA y se preguntan **antes de confirmar**
(`buildBranchQuestion` en `branch-choice.ts`), no al inicio.

Cambio:
1. Si `multiBranch` y `> 1` sede activa y la sesión no tiene `branchId`: tras el saludo, responder la
   lista de sedes (`formatBranchList`) con la pregunta, **sin** catálogo todavía. Reconocer la respuesta con
   `matchBranchByName` (ya existe) y guardar `branchId` en la sesión de chat (`chat-session.ts`, Redis).
2. Con `branchId` en sesión: cargar el menú con un join a `BranchProduct` de esa sede y filtrar con
   `effectiveProduct()` (disponible y con stock > 0 si `trackStock`). **Regla 3:** el prompt, las
   recomendaciones (`category-menu.ts`), las promociones por categoría y `stock-replies.ts` usan esa
   misma lista filtrada; nunca el catálogo de marca.
3. El pedido se crea con el `branchId` de la sesión y precios de la sede; `reserveStock` descuenta en esa sede.
4. Cambio de sede a mitad de conversación ("mejor en la otra sede"): revalidar el borrador
   (`order-draft.ts`) contra la nueva sede y avisar de faltantes, igual que la carta.
5. Las reservas siguen preguntando sede (ya funciona) pero reutilizan la de la sesión si existe.

### 5.3 Limpieza (después de estabilizar Fase 3)
Migración que elimina `MenuItem.trackStock/stockQuantity/lowStockThreshold` tras confirmar que ningún
código los lee (`grep`) y tras un backup.

---

## 6. Protocolo de pruebas seguras (laboratorio local del sábado + rollout)

### 6.1 Laboratorio local (portátil)

- [ ] `git pull` de `main`; rama `feat/inventario-fase1`.
- [ ] Copiar al portátil el dump más reciente de `backups/` (`db_backup_YYYYMMDD_0400.dump`, formato custom)
      por canal cifrado (`scp`). **No** sale del portátil ni se commitea (regla 7); borrar al terminar.
- [ ] Levantar infraestructura con `docker-compose.yml` (dev). Ojo: hoy el compose de desarrollo **no trae
      Redis**; añadir un `redis:7-alpine` local (override `docker-compose.lab.yml`, sin commitear si no aporta)
      o el backend fallará en BullMQ/sesiones.
- [ ] `.env` de laboratorio propio: `DATABASE_URL` a la BD local, **sin** tokens reales de Meta, Wompi ni
      Gemini (usar llaves de prueba o vacías). Así ningún mensaje ni cobro sale a clientes reales.
- [ ] Restaurar: `pg_restore --no-owner -d kobepos_lab backups/db_backup_….dump` dentro del contenedor de Postgres.
- [ ] Anonimizar antes de capturas o pruebas manuales (regla 4): script SQL que reemplaza
      `customerName`, `customerPhone`, `deliveryAddress` de `Order`, `Customer` y `ChatHistory` por datos ficticios.
- [ ] Contar antes de migrar: restaurantes, sedes, restaurantes sin sede, productos con `trackStock`, pedidos.
- [ ] `npx prisma migrate deploy` en local (simula producción) y verificar:
      - cada restaurante tiene exactamente 1 sede `isMain` activa;
      - `BranchProduct` con `trackStock` = productos con `trackStock` previos, mismo `stockCurrent`;
      - número de pedidos y `OrderItem` intacto; `Order.branchId` histórico intacto.
- [ ] Suites (subagente `qa`): backend `tsc --noEmit` + `jest`, frontend `tsc` + build, comandos del `CLAUDE.md`.
- [ ] Prueba manual: venta en caja desde el celular (PWA instalada vía IP local), carrera de la última unidad
      en dos pestañas, cancelación, carta web y bot simulado con 1 sede (comportamiento idéntico a hoy).
- [ ] Probar el rollback: restaurar el dump de nuevo y confirmar que el código anterior arranca con el
      esquema nuevo (las migraciones son aditivas: debe arrancar).

### 6.2 Rollout a producción

1. Backup manual previo además del diario.
2. Con permiso explícito del usuario en ese turno: `./start.sh backend` → avisa migraciones pendientes →
   `docker compose -f docker-compose.prod.yml exec backend npx prisma migrate deploy` → `./start.sh frontend`.
3. **Feature flag solo en el restaurante demo "Restaurante Kobe":** desde el Centro de Mando del SuperAdmin,
   `enabledFeatures = { posCash: true, ... }` únicamente en ese restaurante. `posCash` es `false` en
   `PRO/PLUS` por defecto hasta validar, así que ningún otro cliente ve la Caja. Para el modo sin WhatsApp,
   probar con un restaurante de prueba en tier `CAJA`, nunca cambiando el tier de un cliente real.
4. Observación 48–72 h: logs del backend (`./start.sh logs backend`), conteo de 409 `OUT_OF_STOCK`,
   cuadre manual del Kárdex vs. stock en el demo.
5. Abrir por cliente (override por restaurante) y luego por defecto en el tier.
6. Fase 3 con el mismo patrón: `multiBranch` + 2 sedes de prueba en el demo antes de cualquier cliente multi-sede.

### 6.3 Subagentes por fase

| Fase | Orden | Encargo |
|---|---|---|
| 1 | `backend` | Migración aditiva + backfill SQL, `stock.ts` sobre `BranchProduct` + Kárdex, módulos `pos` e `inventory`, gate `whatsappBot`, rol `CASHIER`. Define contrato. |
| 1 | `frontend` | `/caja` + PWA, `dashboard/inventory`, navegación con `whatsappBot`/`posCash`, `roles.ts`, espejo de `plan-features.ts`. |
| 1 | `qa` | Tests de carrera de stock, idempotencia de cancelación, cobro duplicado, tenant cruzado (cajero de A pidiendo sede de B → 403/404), migración sobre dump. |
| 1 | `supervisor` | Diff completo: regla 1 (ningún `restaurantId`/`branchId` sin validar), SQL de migración, gate del webhook. Veredicto antes de desplegar. |
| 2 | `backend` → `frontend` → `qa` → `supervisor` | `reports/` + exportaciones; `dashboard/reports`; exactitud de totales contra SQL directo; exportes sin datos personales. |
| 3 | `backend` → `frontend` → `qa` → `supervisor` | Carta y bot por sede; regla 3 con tests de prompt (producto sin stock en sede B nunca aparece en el prompt de B). |

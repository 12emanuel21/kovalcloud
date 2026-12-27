import { NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { RECEIPT_FOOTER, buildReceipt, receiptFilename, type ReceiptOrder } from './receipt';
import { RECEIPT_COLUMNS, branchLabel, receiptLines, renderReceiptPdf, winAnsiBytes, wrap } from './receipt-pdf';
import { PERMISSIONS_KEY } from '../permissions/permissions.decorator';

const ORDER: ReceiptOrder = {
  id: 'o1',
  createdAt: new Date('2026-11-29T00:42:00Z'), // 28/11 7:42 p. m. en Colombia
  orderType: 'DELIVERY',
  channel: 'WHATSAPP',
  status: 'PREPARING',
  customerName: 'Ana Pérez',
  customerPhone: '573001112233',
  deliveryAddress: 'Cra 52 # 76-10',
  neighborhood: 'Alto Prado',
  notes: 'Perro: sin cebolla 🧅',
  subtotal: 45000,
  deliveryFee: 5000,
  deliveryFeePending: false,
  total: 50000,
  paymentMethod: 'CASH',
  paymentStatus: 'PENDING',
  items: [
    { quantity: 1, unitPrice: 25000, subtotal: 25000, menuItem: { name: 'Hamburguesa Doble' } },
    { quantity: 2, unitPrice: 10000, subtotal: 20000, menuItem: { name: 'Perro (pequeño)' } },
  ],
  restaurant: { name: 'Betania Express', phone: '3001234567', address: 'Calle 30 # 5-10' },
  branch: { name: 'Sede 2', address: 'Cra. 31 #70B-70B' },
};

describe('Comanda / ticket y comprobante PDF', () => {
  it('el ticket trae local, sede, turno, fecha, tipo, cliente, productos, notas, totales, pago y el pie legal', () => {
    const receipt = buildReceipt(ORDER, 7);
    expect(receipt).toMatchObject({
      restaurantName: 'Betania Express',
      branchName: 'Sede 2',
      address: 'Cra. 31 #70B-70B',
      number: '#07',
      orderTypeLabel: 'Domicilio',
      channelLabel: 'WhatsApp',
      customerName: 'Ana Pérez',
      deliveryAddress: 'Cra 52 # 76-10, Alto Prado',
      subtotal: 45000,
      deliveryFeeLabel: '$5.000',
      total: 50000,
      paymentLabel: 'Efectivo',
      footer: 'Documento soporte interno — No equivale a factura electrónica',
    });
    expect(receipt.dateLabel).toMatch(/28\/11\/2026/);
    expect(receipt.items).toEqual([
      { quantity: 1, name: 'Hamburguesa Doble', unitPrice: 25000, subtotal: 25000 },
      { quantity: 2, name: 'Perro (pequeño)', unitPrice: 10000, subtotal: 20000 },
    ]);
    // Nunca se presenta como factura electrónica
    expect(JSON.stringify(receipt)).not.toMatch(/Factura Electr/);
  });

  it('la comanda de cocina no lleva importes; domicilio pendiente y pagado se rotulan', () => {
    const kitchen = buildReceipt(ORDER, 7, false);
    expect(kitchen).toMatchObject({ subtotal: null, total: null, deliveryFeeLabel: null });
    expect(kitchen.items.every((item) => item.unitPrice === null && item.subtotal === null)).toBe(true);
    expect(buildReceipt({ ...ORDER, deliveryFeePending: true }, 7).deliveryFeeLabel).toBe('Por definir');
    expect(buildReceipt({ ...ORDER, deliveryFee: 0 }, 7).deliveryFeeLabel).toBe('Gratis');
    expect(buildReceipt({ ...ORDER, paymentMethod: 'NEQUI', paymentStatus: 'PAID' }, 7).paymentLabel).toBe('Nequi · Pagado');
    expect(buildReceipt({ ...ORDER, orderType: 'DINE_IN', tableNumber: '4', branch: null }, 7)).toMatchObject({
      deliveryFeeLabel: null,
      deliveryAddress: null,
      tableNumber: '4',
      address: 'Calle 30 # 5-10',
    });
  });

  it('renglones de tirilla: ancho fijo, montos a la derecha, sin emojis', () => {
    const lines = receiptLines(buildReceipt(ORDER, 7)).map((line) => line.text);
    expect(lines.every((line) => line.length <= RECEIPT_COLUMNS)).toBe(true);
    const label = '1x Hamburguesa Doble';
    expect(lines).toContain(`${label}${' '.repeat(RECEIPT_COLUMNS - label.length - '$25.000'.length)}$25.000`);
    // La sede "Sede 2" no se imprime como "Sede Sede 2"
    expect(lines).toContain(`${' '.repeat(Math.floor((RECEIPT_COLUMNS - 6) / 2))}Sede 2`);
    expect(branchLabel('Norte')).toBe('Sede Norte');
    expect(lines.some((line) => line.startsWith('TOTAL') && line.endsWith('$50.000'))).toBe(true);
    expect(lines).toContain('Perro: sin cebolla');
    // El pie legal (en uno o dos renglones centrados)
    expect(lines.map((line) => line.trim()).join(' ')).toContain('Documento soporte interno — No equivale a factura electrónica');
    expect(wrap('una dirección muy larga que no cabe en un solo renglón de la tirilla térmica', 20).every((l) => l.length <= 20)).toBe(true);
  });

  it('PDF válido: cabecera, tabla xref con offsets correctos, texto con tildes en WinAnsi', () => {
    const pdf = renderReceiptPdf(buildReceipt(ORDER, 7));
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const offsets = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(7);
    offsets.forEach((offset, index) => expect(text.slice(offset).startsWith(`${index + 1} 0 obj\n`)).toBe(true));
    expect(text).toContain('/BaseFont /Courier /Encoding /WinAnsiEncoding');
    // "Pérez" con é en WinAnsi (0xE9) y el pie con la raya (0x97)
    expect(pdf.includes(Buffer.from('Ana P\xe9rez', 'latin1'))).toBe(true);
    expect(pdf.includes(Buffer.from('soporte interno \x97 No', 'latin1'))).toBe(true);
    // Paréntesis escapados y emoji descartado
    expect(Buffer.from(winAnsiBytes('Perro (pequeño) 🧅')).toString('latin1')).toBe('Perro \\(peque\xf1o\\) ');
    expect(receiptFilename(buildReceipt(ORDER, 7))).toBe('comprobante-betania-express-07-2026-11-28.pdf');
  });

  describe('servicio y rutas', () => {
    const build = (order: any = { ...ORDER, restaurantId: 'rest-1' }) => {
      const prisma: any = {
        order: { findUnique: jest.fn().mockResolvedValue(order), count: jest.fn().mockResolvedValue(6) },
      };
      return { prisma, service: new OrdersService(prisma, {} as any, {} as any, {} as any, {} as any) };
    };

    it('el dueño recibe importes; la cocina, la comanda sin importes; otro restaurante: prohibido', async () => {
      const { service, prisma } = build();
      await expect(service.receipt('o1', { role: Role.OWNER, restaurantId: 'rest-1', permissions: ['dashboard.view', 'orders.view'] })).resolves.toMatchObject({ total: 50000, number: '#07' });
      // Caja (pos.use) ve importes; Cocina (kds.view) no
      await expect(service.receipt('o1', { role: Role.KITCHEN, restaurantId: 'rest-1', permissions: ['pos.use', 'orders.view'] })).resolves.toMatchObject({ total: 50000 });
      await expect(service.receipt('o1', { role: Role.KITCHEN, restaurantId: 'rest-1', permissions: ['kds.view', 'orders.view'] })).resolves.toMatchObject({ total: null });
      await expect(service.receipt('o1', { role: Role.OWNER, restaurantId: 'rest-2' })).rejects.toThrow();
      expect(prisma.order.findUnique.mock.calls[0][0].include).toMatchObject({ branch: { select: { name: true, address: true } } });
      const { service: empty } = build(null);
      await expect(empty.receipt('x', { role: Role.OWNER, restaurantId: 'rest-1' })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('PDF con nombre de archivo; comanda y PDF exigen orders.view (los importes se ocultan sin permiso)', async () => {
      const { service } = build();
      const { buffer, filename } = await service.receiptPdf('o1', { role: Role.OWNER, restaurantId: 'rest-1', permissions: ['dashboard.view'] });
      expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
      expect(filename).toMatch(/^comprobante-betania-express-07-/);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, OrdersController.prototype.receipt)).toEqual(['orders.view']);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, OrdersController.prototype.receiptPdf)).toEqual(['orders.view']);
      expect(RECEIPT_FOOTER).not.toMatch(/^Factura/);
    });
  });
});

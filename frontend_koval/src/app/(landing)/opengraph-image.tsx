import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

// Tarjeta al compartir kobepos.com en WhatsApp, Facebook, TikTok o X (1200×630, se genera en el build)
export const alt = 'KobePOS: pedidos por WhatsApp 24/7 y menú QR para mesas, con caja, cocina y repartidores conectados';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const CHIPS = ['Mesas con QR', 'WhatsApp 24/7', 'Caja y cocina', 'Repartidores'];

// Inter (OFL) recortada a latín + español (~40 KB c/u): sin ella Satori dibuja todo en peso normal
const FONTS_DIR = join(process.cwd(), 'src/app/(landing)/_og-fonts');

export default async function OpengraphImage() {
  const [extraBold, medium] = await Promise.all([
    readFile(join(FONTS_DIR, 'Inter-ExtraBold.subset.otf')),
    readFile(join(FONTS_DIR, 'Inter-Medium.subset.otf')),
  ]);
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 80px',
          background: 'linear-gradient(135deg, #020617 0%, #022c22 55%, #065f46 100%)',
          color: 'white',
          fontFamily: 'Inter',
          fontWeight: 500,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div
            style={{
              width: 76,
              height: 76,
              borderRadius: 20,
              background: 'linear-gradient(180deg, #10b981 0%, #059669 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 46,
              fontWeight: 800,
            }}
          >
            K
          </div>
          <div style={{ display: 'flex', fontSize: 46, fontWeight: 800 }}>
            Kobe<span style={{ color: '#34d399' }}>POS</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', fontSize: 66, fontWeight: 800, lineHeight: 1.08, maxWidth: 1040 }}>
            Controla, gestiona y vende mejor todos los días.
          </div>
          <div style={{ display: 'flex', fontSize: 30, color: '#a7f3d0', maxWidth: 1000 }}>
            Pedidos por WhatsApp 24/7 y menú QR para mesas, sin dejar escapar ni un solo pedido.
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24 }}>
          <div style={{ display: 'flex', gap: 10 }}>
            {CHIPS.map((chip) => (
              <div
                key={chip}
                style={{
                  display: 'flex',
                  padding: '9px 18px',
                  borderRadius: 999,
                  border: '2px solid rgba(52, 211, 153, 0.45)',
                  background: 'rgba(16, 185, 129, 0.12)',
                  fontSize: 22,
                  color: '#d1fae5',
                }}
              >
                {chip}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', fontSize: 28, fontWeight: 700, color: '#34d399' }}>kobepos.com</div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Inter', data: extraBold, style: 'normal', weight: 800 },
        { name: 'Inter', data: medium, style: 'normal', weight: 500 },
      ],
    },
  );
}

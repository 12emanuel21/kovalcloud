import { ImageResponse } from 'next/og';

// Imagen al compartir kobepos.com en WhatsApp, Facebook, etc. (se genera en el build)
export const alt = 'KobePOS: pedidos por WhatsApp y control total para restaurantes';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '72px 80px',
          background: 'linear-gradient(135deg, #022c22 0%, #064e3b 55%, #059669 100%)',
          color: 'white',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: 18,
              background: '#10b981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 44,
              fontWeight: 800,
            }}
          >
            K
          </div>
          <div style={{ display: 'flex', fontSize: 44, fontWeight: 800 }}>
            Kobe<span style={{ color: '#6ee7b7' }}>POS</span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.1, maxWidth: 980 }}>
            Deja de perder pedidos en WhatsApp y toma el control total de tu restaurante.
          </div>
          <div style={{ fontSize: 30, color: '#a7f3d0' }}>Asistente de WhatsApp · Caja · Cocina · Domicilios</div>
        </div>
        <div style={{ display: 'flex', fontSize: 28, color: '#d1fae5' }}>kobepos.com · Solicita tu demostración gratis</div>
      </div>
    ),
    size,
  );
}

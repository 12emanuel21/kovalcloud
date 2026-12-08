import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/landing';

/**
 * /robots.txt: Google indexa la landing comercial; el panel, el login, la API y las vistas privadas
 * (encuestas, cocina, tickets de pedido) quedan fuera del buscador.
 * Las cartas públicas (/menu/...) siguen permitidas: son la vitrina de cada restaurante.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/dashboard', '/login', '/api', '/feedback', '/kds', '/kitchen', '/ticket'],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}

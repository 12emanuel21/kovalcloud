import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/landing';

/** /sitemap.xml para Google Search Console: hoy la única página comercial es la landing */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: SITE_URL,
      // Se genera al compilar: cada despliegue del frontend actualiza la fecha
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 1.0,
    },
  ];
}

import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_INTERNAL_URL || "http://koval_backend:4000";

// Cabeceras de seguridad en todas las rutas (páginas, /public y /videos). nginx no las agrega: en nginx un
// add_header dentro de un location anula los del server y se perderían en /videos/ y /uploads/.
const SECURITY_HEADERS = [
  // El navegador no "adivina" el tipo de un archivo (un .jpg con HTML dentro no se ejecuta)
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Anti-clickjacking: el panel no se puede incrustar en un iframe de otra web
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  // Sin "X-Powered-By: Next.js"
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Solo modo dev: Next bloquea por defecto peticiones de orígenes distintos de localhost.
  // Permitimos los subdominios de restaurante y el túnel temporal de Cloudflare.
  allowedDevOrigins: ['*.localhost', '*.trycloudflare.com'],
  async rewrites() {
    return [
      // Permite usar /api también al acceder directo por :3030 (sin Nginx)
      { source: "/api/:path*", destination: `${BACKEND_URL}/:path*` },
    ];
  },
};

export default nextConfig;

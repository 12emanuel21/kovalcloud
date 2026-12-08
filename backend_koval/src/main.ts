import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { corsOrigin } from './common/cors-origins';
import type { NextFunction, Request, Response } from 'express';

async function bootstrap() {
  // rawBody: conserva los bytes originales del cuerpo (req.rawBody) para verificar
  // la firma HMAC de los webhooks de Meta (x-hub-signature-256).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });

  // Detrás de nginx: confiar en 1 proxy para que req.ip sea la IP real del cliente
  // (X-Forwarded-For). Imprescindible para el rate limiting por IP.
  app.set('trust proxy', 1);

  // Cabeceras de seguridad en todas las respuestas de la API (y sin anunciar "X-Powered-By: Express").
  // La API solo responde JSON y archivos: ni se incrusta en iframes ni se interpreta como otro tipo.
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // CORS: FRONTEND_URL, kobepos.com, www.kobepos.com y el dominio anterior (ver common/cors-origins.ts)
  app.enableCors({ origin: corsOrigin });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));

  const port = process.env.PORT || 4000;
  await app.listen(port);
  console.log(`🚀 Backend corriendo en: http://localhost:${port}`);
}
bootstrap();
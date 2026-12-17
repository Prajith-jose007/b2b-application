import 'reflect-metadata';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import type { Request, Response, NextFunction } from 'express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { enrichContract } from './common/openapi';
import { MessageHub } from './modules/messages/message-hub';
import { ProblemFilter } from './common/http';
export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    logger: process.env.NODE_ENV === 'test' ? false : ['error', 'warn', 'log'],
  });
  app.useBodyParser('json', { limit: '512kb' });
  app.useBodyParser('urlencoded', { limit: '512kb', extended: false });
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());
  app.useGlobalFilters(new ProblemFilter());
  app
    .getHttpAdapter()
    .getInstance()
    .get('/', (_req: Request, res: Response) => {
      res.redirect(302, '/api/docs');
    });
  const origins = (process.env.WEB_ORIGIN || 'http://localhost:3000,http://127.0.0.1:3000').split(
    ',',
  );
  app.enableCors({ origin: origins, credentials: true });
  const attempts = new Map<string, { count: number; reset: number }>();
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.includes('/webhooks/')) return next();
    const now = Date.now();
    if (attempts.size > 10000)
      for (const [key, value] of attempts) if (value.reset < now) attempts.delete(key);
    const photoUpload = req.method === 'POST' && req.path === '/api/v1/media/images';
    const key = `${req.ip}:${photoUpload ? 'uploads' : req.path.includes('/auth/') ? 'auth' : 'api'}`;
    let bucket = attempts.get(key);
    if (!bucket || bucket.reset < now) {
      bucket = { count: 0, reset: now + 60000 };
      attempts.set(key, bucket);
    }
    bucket.count++;
    const limit =
      photoUpload || (req.path.includes('/auth/') && !req.path.endsWith('/me')) ? 20 : 300;
    if (bucket.count > limit)
      return res.status(429).json({
        title: 'Too many requests. Try again in a minute.',
        status: 429,
        code: 'RATE_LIMITED',
      });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && !origins.includes(origin))
        return res
          .status(403)
          .json({ title: 'Origin is not allowed.', status: 403, code: 'ORIGIN_REJECTED' });
      if (req.cookies?.roam_session && !req.headers.authorization && !origin)
        return res.status(403).json({
          title: 'Origin header required for cookie-authenticated writes.',
          status: 403,
          code: 'CSRF_REJECTED',
        });
      if (req.headers['sec-fetch-site'] === 'cross-site')
        return res.status(403).json({
          title: 'Cross-site writes are not allowed.',
          status: 403,
          code: 'CSRF_REJECTED',
        });
    }
    next();
  });
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Roam marketplace API')
      .setVersion('1.0')
      .addCookieAuth('roam_session')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('api/docs', app, enrichContract(doc));
  app.get(MessageHub).attach(app.getHttpServer(), origins);
  await app.init();
  return app;
}

import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import compress from '@fastify/compress';
import multipart from '@fastify/multipart';
import { RequestMethod, ValidationPipe, VersioningType } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import type { OpenAPIObject } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { ConfiguredIoAdapter } from './infrastructure/configured-io.adapter.js';
import { ApiProblem } from './contracts/web-contract.dto.js';
import { parseTrustProxy } from './config/trust-proxy.js';
import { getRequestPath } from './common/request-context.js';

export async function createApplication(): Promise<{
  app: NestFastifyApplication;
  doc: OpenAPIObject;
}> {
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY ?? 'false');
  const production = process.env.NODE_ENV === 'production';
  const adapter = new FastifyAdapter({
    trustProxy,
    logger: {
      serializers: {
        req: (request: { method: string; url: string }) => ({
          method: request.method,
          path: getRequestPath(request.url),
        }),
      },
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers.set-cookie',
        'password',
        'token',
        'secret',
      ],
    },
    bodyLimit: 1_048_576,
    requestTimeout: 120_000,
    keepAliveTimeout: 5000,
    maxRequestsPerSocket: 1000,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
  });
  adapter.getInstance().server.headersTimeout = 15_000;
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    rawBody: true,
  });
  await app.register(cookie as never);
  await app.register(helmet as never, {
    contentSecurityPolicy: false,
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: production ? { maxAge: 31536000, includeSubDomains: false } : false,
  });
  await app.register(compress as never);
  await app.register(multipart as never, { limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
  adapter.getInstance().addHook('onSend', async (_request, reply) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });
  app.enableShutdownHooks();
  app.setGlobalPrefix('api', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  const origins =
    process.env.CORS_ORIGINS?.split(',')
      .map((v) => v.trim())
      .filter(Boolean) ?? [];
  app.enableCors({
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    origin(origin, callback) {
      callback(null, !origin || origins.includes(origin));
    },
  });
  app.useWebSocketAdapter(new ConfiguredIoAdapter(app, origins));
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Asianature API')
      .setVersion('1.0')
      .addCookieAuth('access_token')
      .build(),
    { extraModels: [ApiProblem] },
  );
  doc.components = {
    ...(doc.components ?? {}),
    schemas: {
      ...(doc.components?.schemas ?? {}),
      CheckoutResult: {
        oneOf: [
          { $ref: '#/components/schemas/PaddleCheckout' },
          { $ref: '#/components/schemas/Pay2sCheckout' },
        ],
      },
    },
  };
  if (!production) SwaggerModule.setup('docs', app, doc, { jsonDocumentUrl: '/api-json' });
  return { app, doc };
}

async function bootstrap() {
  const { app } = await createApplication();
  await app.listen(Number(process.env.PORT ?? 4000), process.env.HOST ?? '127.0.0.1');
}
if (process.env.NODE_ENV !== 'test') void bootstrap();

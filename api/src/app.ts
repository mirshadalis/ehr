import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AuthModule, sessionCookie, webOrigin } from './modules/auth/auth.module.js';
import { ProfileModule } from './modules/profile/profile.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { AppointmentsModule } from './modules/appointments/appointments.module.js';
import { LogsModule } from './modules/logs/logs.module.js';
import { RecordsModule } from './modules/records/records.module.js';
import { VitalsModule } from './modules/vitals/vitals.module.js';

@Controller()
class AppController {
  @Get()
  getStatus() {
    return { service: 'ehr-api', status: 'ok' };
  }
}

@Module({ imports: [AuthModule, ProfileModule, RecordsModule, AppointmentsModule, HealthModule, AdminModule, LogsModule, VitalsModule], controllers: [AppController] })
class AppModule {}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.disable('x-powered-by');
  if (process.env.API_TRUST_PROXY === '1' || process.env.VERCEL === '1') app.set('trust proxy', 1);
  app.use((_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    next();
  });
  app.enableCors({ origin: webOrigin().origin, credentials: true });
  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === '1') {
    const openApi = new DocumentBuilder()
      .setTitle('Blockchain EHR API')
      .setVersion('0.2.0')
      .addCookieAuth(sessionCookie, { type: 'apiKey' }, sessionCookie)
      .build();
    SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, openApi));
  }
  return app;
}

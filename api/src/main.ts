import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AuthModule, sessionCookie, webOrigin } from './auth.js';
import { ProfileModule } from './profile.js';
import { AdminModule } from './admin.js';
import { HealthModule } from './health.js';
import { AppointmentsModule } from './appointments.js';
import { RecordsModule } from './records.js';

@Controller()
class AppController {
  @Get()
  getStatus() {
    return { service: 'ehr-api', status: 'ok' };
  }
}

@Module({ imports: [AuthModule, ProfileModule, RecordsModule, AppointmentsModule, HealthModule, AdminModule], controllers: [AppController] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  if (process.env.API_TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.enableShutdownHooks();
  app.enableCors({ origin: webOrigin().origin, credentials: true });
  const openApi = new DocumentBuilder()
    .setTitle('Blockchain EHR API')
    .setVersion('0.2.0')
    .addCookieAuth(sessionCookie, { type: 'apiKey' }, sessionCookie)
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, openApi));
  await app.listen(Number(process.env.API_PORT ?? 3001), process.env.API_HOST ?? '127.0.0.1');
}

void bootstrap();

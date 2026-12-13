import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AuthModule, webOrigin } from './auth.js';
import { ProfileModule } from './profile.js';

@Controller()
class AppController {
  @Get()
  getStatus() {
    return { service: 'ehr-api', status: 'ok' };
  }
}

@Module({ imports: [AuthModule, ProfileModule], controllers: [AppController] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.enableCors({ origin: webOrigin().origin, credentials: true });
  await app.listen(Number(process.env.API_PORT ?? 3001), '127.0.0.1');
}

void bootstrap();

import { NestFactory } from '@nestjs/core';
import { loadEnvFile } from 'node:process';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  loadEnvFile('.env');
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
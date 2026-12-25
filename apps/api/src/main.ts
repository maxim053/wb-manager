import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app';
import { db } from './data-source';
import { env } from './env';
async function main() {
  await db.initialize();
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: env.CORS_ORIGIN });
  app.enableShutdownHooks();
  await app.listen(env.PORT, '0.0.0.0');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

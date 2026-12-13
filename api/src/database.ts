import { Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';

@Injectable()
export class Database extends Pool implements OnModuleDestroy {
  constructor() {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
    super({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 4000 });
  }

  async onModuleDestroy() {
    await this.end();
  }
}

@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}

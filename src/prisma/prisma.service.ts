import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { Pool } from 'pg';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {

  constructor() {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL
    })

    const adapter = new PrismaPg(pool)

    super({ adapter })
  }

  async onModuleInit() {
    await this.$connect()
    console.log('✅️PostgreSQL 18 数据库连接成功（Prisma 7）');
  }

  async onModuleDestroy() {
    await this.$disconnect()
    console.log('数据库连接已断开');
  }
}

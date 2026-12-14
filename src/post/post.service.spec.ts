import { BadRequestException } from '@nestjs/common';
import { describe, it, expect, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { PostService } from './post.service.js';

function setup() {
  const prisma = {
    post: {
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
    },
    $transaction: vi.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
  };
  const service = new PostService(prisma as unknown as PrismaService);
  return { service, prisma };
}

describe('PostService published filter', () => {
  it.each([
    ['true', { published: true }],
    ['false', { published: false }],
    [undefined, {}],
  ] as const)('parses published=%s for count and list', async (published, where) => {
    const { service, prisma } = setup();
    const result = await service.findAll({ published });
    expect(prisma.post.count).toHaveBeenCalledWith({ where });
    expect(prisma.post.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(result.pagination.total).toBe(0);
    expect(result.list).toEqual([]);
  });

  it.each(['', '0', '1', 'FALSE', 'invalid'])('rejects published=%s before querying', async (published) => {
    const { service, prisma } = setup();
    await expect(service.findAll({ published })).rejects.toThrow(BadRequestException);
    expect(prisma.post.count).not.toHaveBeenCalled();
    expect(prisma.post.findMany).not.toHaveBeenCalled();
  });
});

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { QueryUserDto } from './dto/query-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateUserDto) {
    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        password: dto.password,
        role: dto.role ?? 'user'
      }
    })

    return {
      success: true,
      data: user
    }
  }

  // 分页
  async findAll(query: QueryUserDto) {
    const page = Number(query.page) || 1
    const pageSize = Math.min(Number(query.pageSize) || 10, 100)

    // 偏移
    const skip = (page - 1) * pageSize

    const where: any = {}

    // name 搜索：模糊匹配，contains 相当于 SQL 的 LIKE '%xxx%'
    // mode: 'insensitive' 表示忽略大小写（PostgreSQL 专用配置）
    if (query.name) {
      where.name = {
        contains: query.name,
        mode: 'insensitive',
      }
    }

    // role 过滤：精确匹配
    if (query.role) {
      where.role = query.role
    }

    const [total, list] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),

      this.prisma.user.findMany({
        where,
        skip,
        take: pageSize,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
          updatedAt: true
        },
        orderBy: { createdAt: 'desc' }
      })
    ])

    const totalPages = Math.ceil(total / pageSize)

    return {
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1
      },
      list,
    }
  }

  // 更新用户
  async update(id: number, dto: UpdateUserDto) {
    const exists = await this.prisma.user.findUnique({ where: { id } })

    if (!exists) {
      return {
        success: false,
        message: `用户${id}不存在`
      }
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: dto,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        updatedAt: true
      }
    })

    return {
      success: true,
      message: '更新成功',
      data: updated
    }
  }

  async findOne(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        posts: {
          select: {
            id: true,
            title: true,
            published: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        }
      }
    })

    if (!user) {
      return {
        success: false,
        message: `用户ID ${id} 不存在`
      }
    }

    return {
      success: true,
      data: user
    }
  }

  async remove(id: number) {
    const exists = await this.prisma.user.findUnique({ where: { id } })

    if(!exists) {
      return {
        success: false,
        message: `用户ID ${id} 不存在`
      }
    }

    await this.prisma.user.delete({ where: { id } })
    return {
      success: true,
      message: `用户 ${id} 已删除`
    }
  }
}
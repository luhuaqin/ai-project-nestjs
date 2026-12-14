FROM node:20-alpine AS builder

WORKDIR /app

RUN npm install --global pnpm@10.12.2 --registry=https://registry.npmmirror.com

COPY package.json pnpm-lock.yaml ./

RUN pnpm install --frozen-lockfile --registry=https://registry.npmmirror.com

COPY prisma ./prisma
COPY prisma7.config.ts ./prisma.config.ts

COPY . .

RUN pnpm exec prisma generate

RUN pnpm run build

RUN pnpm prune --prod

FROM node:20-alpine AS runner

ENV NODE_ENV=production

WORKDIR /app

COPY --from=builder /app/package*.json ./

COPY --from=builder /app/node_modules ./node_modules

COPY --from=builder /app/dist ./dist

COPY --from=builder /app/src/generated ./src/generated

COPY --from=builder /app/prisma ./prisma

COPY --from=builder /app/prisma.config.ts ./

EXPOSE 3000

CMD ["node", "dist/main.js"]



# 部署无关-纯笔记
# 进入 PostgreSQL 容器的命令行
# docker compose exec postgres sh -c "psql -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\""

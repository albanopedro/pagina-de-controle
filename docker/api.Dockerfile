# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

# --- Desenvolvimento: o código vem por bind mount, aqui só as dependências ---
FROM base AS development
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile
EXPOSE 3333
CMD ["pnpm", "--filter", "@sld/api", "dev"]

# --- Build de produção ------------------------------------------------------
FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile \
  && pnpm --filter @sld/api... build \
  && pnpm --filter @sld/api deploy --prod --legacy /out

# --- Runtime ----------------------------------------------------------------
FROM base AS production
ENV NODE_ENV=production
COPY --from=build --chown=node:node /out /app
USER node
EXPOSE 3333
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3333/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

# syntax=docker/dockerfile:1
# One-off operations image (migrations, first platform admin, KPI rebuild). Not a server.
# Build from the repo root:  docker build -f infra/hostinger/tools.Dockerfile -t zemmer-tools .

FROM node:24-alpine
RUN apk add --no-cache libc6-compat openssl && npm install -g pnpm@11.25.0
WORKDIR /repo
ENV CI=1
COPY . .
# @gym/auth holds the operator scripts; "..." adds everything it depends on (@gym/db, core, …).
RUN pnpm install --frozen-lockfile --filter "@gym/auth..." \
  && pnpm --filter @gym/db db:generate
CMD ["pnpm", "db:deploy"]

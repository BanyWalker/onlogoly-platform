# 硕元本体平台前端镜像
# 构建上下文为仓库根目录：docker build -f deploy/web/Dockerfile .

FROM node:22-alpine AS build
WORKDIR /app

# husky 的 prepare 脚本需要 Git 仓库上下文
RUN apk add --no-cache git
RUN corepack enable && corepack prepare pnpm@10.25.0 --activate

COPY apps/x-yuan-ontology-web/package.json apps/x-yuan-ontology-web/pnpm-lock.yaml apps/x-yuan-ontology-web/.npmrc ./
RUN git init -q && pnpm install --frozen-lockfile

COPY apps/x-yuan-ontology-web/ ./
RUN pnpm run build-only

FROM nginx:1.27-alpine
ENV TZ=Asia/Shanghai

COPY deploy/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

# 部署配置

`local/` 用于开发环境，`test/` 用于集成和验收环境，`prod/` 用于生产部署模板。各环境只提交配置模板和部署定义，不提交密钥、真实连接信息或生产数据。

数据库迁移由部署流程显式执行；部署配置不得通过一份不可追溯的 `init.sql` 隐式重建完整业务库。

## Docker Compose 部署（局域网主机）

`docker-compose.yml` 提供前后端两容器的一键部署：后端以 Maven 多阶段构建 JAR 并运行于 JDK 21，前端以 pnpm 构建静态包并由 nginx 提供单页应用与 `/api`、`/swagger-ui`、`/v3/api-docs` 同源反代。工作空间数据通过卷挂载，不进入镜像。

在部署机器上按以下步骤操作（构建上下文为本仓库根目录）：

```bash
cp deploy/.env.example deploy/.env
# 按实际部署路径修改 XIYUAN_DATA_HOST_DIR 与端口
mkdir -p "$XIYUAN_DATA_HOST_DIR/workspaces"
docker compose -f deploy/docker-compose.yml build
docker compose -f deploy/docker-compose.yml up -d
docker compose -f deploy/docker-compose.yml ps
```

验证：`curl http://<主机>:<API_PORT>/actuator/health` 应返回 `{"status":"UP"}`；浏览器打开 `http://<主机>:<WEB_PORT>/`。数据目录内应预先放置 `workspaces/<XIYUAN_WORKSPACE_ID>/`，备份时需连同 `.store` 与 `.facts-store` 一起复制。

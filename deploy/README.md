# 硕元本体平台部署

硕元本体平台的 Compose 项目名为 `yuan-ontology`。服务、容器和本地镜像使用相同名称。

| 服务 | 默认主机端口 | 容器端口 |
| --- | --- | --- |
| `yuan-ontology-web` | 5174 | 80 |
| `yuan-ontology-api` | 18080 | 8080 |

`local/` 用于开发环境，`test/` 用于集成和验收环境，`prod/` 用于生产部署模板。各环境只提交配置模板和部署定义，不提交密钥、真实连接信息或生产数据。

数据库迁移由部署流程显式执行；部署配置不得通过一份不可追溯的 `init.sql` 隐式重建完整业务库。

## Docker Compose 部署（局域网主机）

`docker-compose.yml` 提供前后端两容器的一键部署：后端以 Maven 多阶段构建 JAR 并运行于 JDK 21，前端以 pnpm 构建静态包并由 nginx 提供单页应用与 `/api`、`/swagger-ui`、`/v3/api-docs` 同源反代。工作空间数据通过卷挂载，不进入镜像。

首次部署时，在仓库根目录复制配置模板。编辑 `deploy/.env`，将 `YUAN_ONTOLOGY_DATA_HOST_DIR` 设为主机上的数据目录，核对 `YUAN_ONTOLOGY_WORKSPACE_ID` 和端口。已有部署请先阅读下方升级说明。

```bash
cp -n deploy/.env.example deploy/.env
# 编辑 deploy/.env 后检查挂载源、工作空间和端口
docker compose -f deploy/docker-compose.yml config
docker compose -f deploy/docker-compose.yml build
docker compose -f deploy/docker-compose.yml up -d
docker compose -f deploy/docker-compose.yml ps
```

运行 `curl http://<主机>:<API_PORT>/actuator/health` 应返回 `{"status":"UP"}`。在浏览器打开 `http://<主机>:<WEB_PORT>/` 和 `/api-docs`，核对平台名称和工作空间。

### 从旧版 Compose 升级

1. 保留原 `deploy/.env`。旧变量 `XIYUAN_DATA_HOST_DIR` 和 `XIYUAN_WORKSPACE_ID` 仍可用。改用 `YUAN_ONTOLOGY_*` 时保留原值，Compose 优先使用非空的新变量。无需移动数据目录。
2. 用 `docker compose -f deploy/docker-compose.yml config` 核对 `/data` 的挂载源和工作空间。先构建新镜像，再用旧版配置停止 `xiyuan-platform` 项目。备份整个 `workspaces/<工作空间标识>/`，包括隐藏目录。
3. 旧服务停止后，再用新版配置执行 `up -d`。两个项目使用相同端口，同一工作空间只能由一个后端写入。核对健康状态和已有数据后再清理旧容器。

### 独立前端 Kubernetes 模板

前端目录中的 `k8s-deploy.yaml` 使用 `yuan-ontology-web` 作为 Deployment 和 Service 名称。配套的独立 Nginx 配置使用 `/yuan-ontology/`，构建时设置 `VITE_BASE_URL=/yuan-ontology/`。升级时同步更新入口路由，并确认旧 Service 已释放 NodePort `31256`。Compose 仍从根路径 `/` 提供前端。

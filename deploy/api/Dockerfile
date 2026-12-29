# 硕元本体平台后端 API 镜像
# 构建上下文为仓库根目录：docker build -f deploy/api/Dockerfile .

FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build

# 先单独拷贝 POM，预热依赖缓存
COPY services/api/pom.xml ./pom.xml
RUN mvn -B -ntp dependency:go-offline || true

COPY services/api/src ./src
RUN mvn -B -ntp clean package -DskipTests

FROM eclipse-temurin:21-jre
ENV TZ=Asia/Shanghai
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /build/target/yuan-ontology-api-0.0.1-SNAPSHOT.jar /app/app.jar

# 数据目录由 docker-compose 挂载，容器内固定为 /data
ENV SERVER_ADDRESS=0.0.0.0 \
    SERVER_PORT=8080 \
    YUAN_ONTOLOGY_STORAGE_BACKEND=json \
    YUAN_ONTOLOGY_DATA_DIR=/data

EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75.0", "-jar", "/app/app.jar"]

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --workspace frontend --include-workspace-root
COPY frontend frontend
ENV VITE_API_URL=/api
RUN npm run build -w frontend

FROM nginx:1.28-alpine AS runtime
COPY --from=build /app/frontend/dist /usr/share/nginx/html
COPY infra/nginx/nginx.conf.template /etc/nginx/radar.conf.template
COPY infra/nginx/api.conf /etc/nginx/api.conf
COPY infra/nginx/start.sh /usr/local/bin/radar-nginx
RUN chmod 755 /usr/local/bin/radar-nginx
USER nginx
EXPOSE 8080 8443
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["/usr/local/bin/radar-nginx"]

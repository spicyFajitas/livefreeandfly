FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /app/homelab
COPY homelab/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY homelab/auth.mjs homelab/server.mjs homelab/database.mjs homelab/backup.mjs homelab/snow.mjs homelab/privacy.html ./
COPY cabin/ ../cabin/
COPY LICENSE ../
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]

FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS dependencies
WORKDIR /app/homelab
COPY homelab/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# Ship only the application and its dependencies, without npm or a shell.
FROM dhi.io/node:24-debian13@sha256:1358b5eba9e6a28d22b27370b7c32ca2a8f5fe83879445978801405a5616d9dd
WORKDIR /app/homelab
COPY --from=dependencies /app/homelab/package*.json ./
COPY --from=dependencies /app/homelab/node_modules ./node_modules
COPY homelab/auth.mjs homelab/server.mjs homelab/database.mjs homelab/backup.mjs homelab/snow.mjs homelab/privacy.html ./
COPY cabin/ ../cabin/
COPY LICENSE ../
USER 1000:1000
EXPOSE 8080
CMD ["node", "server.mjs"]

# Faultline — single-container deployment. SQLite lives on a volume.
FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production PORT=4317 DATABASE_PATH=/app/data/faultline.db
RUN addgroup -S faultline && adduser -S faultline -G faultline \
  && mkdir -p /app/data && chown -R faultline:faultline /app
COPY --from=builder --chown=faultline:faultline /app/.next ./.next
COPY --from=builder --chown=faultline:faultline /app/node_modules ./node_modules
COPY --from=builder --chown=faultline:faultline /app/package.json ./package.json
COPY --from=builder --chown=faultline:faultline /app/public ./public
USER faultline
EXPOSE 4317
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4317/api/health || exit 1
CMD ["npm", "start"]

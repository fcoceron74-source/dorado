# DORADO PLATFORM — Cloud Run
FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY --chown=node:node . .
RUN mkdir -p /app/logs && chown -R node:node /app
USER node

# Cloud Run inyecta PORT=8080; index.js también permite 3000 en local.
EXPOSE 8080
CMD ["node", "index.js"]

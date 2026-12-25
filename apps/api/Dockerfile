FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY . .
RUN npm run build -w @wb/api
RUN mkdir -p /app/uploads/ab /app/uploads/card-compare && chown -R node:node /app/uploads /app/apps/api/dist
USER node
CMD ["sh", "-c", "npm run migration:run -w @wb/api && npm run seed -w @wb/api && npm run start -w @wb/api"]

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY contracts/package.json contracts/
COPY web/package.json web/
RUN npm ci --workspace api --include-workspace-root
COPY api/tsconfig.json api/
COPY api/src api/src
RUN npm run build --workspace api

FROM node:24-bookworm-slim
ENV NODE_ENV=production API_HOST=0.0.0.0 API_PORT=3001
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY contracts/package.json contracts/
COPY web/package.json web/
RUN npm ci --workspace api --omit=dev
COPY --from=build /app/api/dist api/dist
COPY contracts/abi contracts/abi
USER node
EXPOSE 3001
CMD ["node", "api/dist/main.js"]

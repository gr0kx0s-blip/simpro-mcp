# Read-only Core image.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist/src ./dist/src
COPY package.json LICENSE ./
LABEL io.modelcontextprotocol.server.name="io.github.gr0kx0s-blip/simpro-mcp"
LABEL org.opencontainers.image.source="https://github.com/gr0kx0s-blip/simpro-mcp"
USER node
ENTRYPOINT ["node", "dist/src/index.js"]

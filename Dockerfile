FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY vite.config.ts tsconfig.json ./
COPY src ./src
ARG VITE_DEV_TOOLS=false
ARG PUBLIC_ORIGIN=
RUN npm run build

FROM oven/bun:1.3.14-alpine
WORKDIR /app
COPY --chown=bun:bun src ./src
COPY --chown=bun:bun tests/server ./tests/server
COPY --from=build --chown=bun:bun /app/build ./public
USER bun
ARG VITE_DEV_TOOLS=false
ENV VITE_DEV_TOOLS=$VITE_DEV_TOOLS
ENV NODE_ENV=production
ENV STATIC_ROOT=/app/public
EXPOSE 3000
CMD ["bun", "src/server/server.ts"]

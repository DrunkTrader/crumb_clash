# Build stage: needs the dev tools to lint, test and bundle into bin/.
FROM node:22-alpine AS build
WORKDIR /usr/src/app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx gulp build

# Runtime stage: production dependencies and build output only.
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /usr/src/app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY config.js LICENSE ./
COPY --from=build /usr/src/app/bin ./bin
# TRUST_PROXY=true|false must be given at run time or the server will not start.
# Arenas, payments and weekly scores. Mount a volume here to keep them.
RUN mkdir data && chown node data

USER node
EXPOSE 3000
HEALTHCHECK --interval=5m --timeout=3s \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/ || exit 1
CMD ["node", "bin/server/server.js"]

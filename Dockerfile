# The build output is the same for every platform, so it is made only once.
FROM --platform=$BUILDPLATFORM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY src src
RUN npm run build

# Has no shell or package manager, and runs as user 65532.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /src/dist dist
EXPOSE 3000
CMD ["dist/server.js"]

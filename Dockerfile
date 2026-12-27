# The build output is the same for every platform, so it is made only once.
FROM --platform=$BUILDPLATFORM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /src
COPY .npmrc package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY src src
RUN npm run build

# Has no shell or package manager, and runs as user 65532. Renovate updates its digest, but the Node
# version is part of the name, so change that by hand along with the one above.
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /src/dist dist
EXPOSE 3000
# Node itself refuses to write files, start processes or threads, or read files other than these.
CMD ["--permission", "--allow-net", "--disable-warning=ExperimentalWarning", \
  "--allow-fs-read=/app", "--allow-fs-read=/var/run/secrets/kubernetes.io/serviceaccount", \
  "--allow-fs-read=/var/run/secrets/kubepage", "dist/server.js"]

# syntax=docker/dockerfile:1
# ---------- Stage 1: build the Vite app ----------
FROM node:20-alpine AS build
WORKDIR /app

# Install deps. Prefer the fast/reproducible `npm ci`, but fall back to
# `npm install` if package-lock.json is out of sync so the build never breaks.
COPY package*.json ./
RUN npm ci || npm install

# The API URL is baked in at build time. .env is gitignored (not in the image),
# so pass these as build args in your deploy platform. For a production image:
#   --build-arg VITE_APP_ENV=production
#   --build-arg VITE_PROD_API_URL=https://api.your-domain.com/api
ARG VITE_APP_ENV=production
ARG VITE_PROD_API_URL=/api
ARG VITE_DEV_API_URL=/api
ENV VITE_APP_ENV=$VITE_APP_ENV
ENV VITE_PROD_API_URL=$VITE_PROD_API_URL
ENV VITE_DEV_API_URL=$VITE_DEV_API_URL
# Error Hub: which build this is, baked into the bundle (.git is not in the image):
#   --build-arg VITE_RELEASE=$(git rev-parse --short HEAD)
ARG VITE_RELEASE=""
ENV VITE_RELEASE=$VITE_RELEASE
COPY . .
RUN npm run build
# Error Hub source maps (phase 2): upload the hidden maps for this release, then
# remove them from dist/ — they are never served. The API key is a BUILD SECRET
# (not a build arg, so it never lands in the image or its history):
#   docker build --secret id=errorhub_key,env=ERROR_HUB_API_KEY \
#     --build-arg ERROR_HUB_SOURCEMAP_URL=https://errorhub.example.com/api/ingest/sourcemaps ...
# Without the secret the maps are only deleted (a warning) and the build succeeds.
ARG ERROR_HUB_SOURCEMAP_URL=""
RUN --mount=type=secret,id=errorhub_key \
    ERROR_HUB_API_KEY="$(cat /run/secrets/errorhub_key 2>/dev/null || true)" \
    ERROR_HUB_SOURCEMAP_URL="$ERROR_HUB_SOURCEMAP_URL" \
    node scripts/upload-sourcemaps.mjs

# ---------- Stage 2: serve static files with nginx ----------
FROM nginx:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
# Serve on port 80 — set the repoguard-app port to 80 in EasyPanel.
EXPOSE 80
# No Docker HEALTHCHECK — EasyPanel does its own health monitoring; a failing
# container healthcheck here causes the "unhealthy -> restart" (yellow) loop.
CMD ["nginx", "-g", "daemon off;"]

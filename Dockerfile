# Builds the page and runs it with plays kept in /data.
# Mount a volume there or they are lost with the container. There is no VOLUME
# line on purpose: Railway refuses to build a Dockerfile that has one.
#
#   docker build -t recently-played .
#   docker run -d -p 3000:3000 -v recently-played-data:/data recently-played

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV DATA_DIR=/data
ENV PORT=3000
COPY --from=build /app/package.json ./
COPY --from=build /app/next.config.js ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
EXPOSE 3000
CMD ["npm", "start"]

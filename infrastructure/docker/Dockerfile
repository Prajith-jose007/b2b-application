FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY . .
RUN npm ci && npm run db:generate && npm run build
ENV NODE_ENV=production
ENV HOST=0.0.0.0
USER node
# Run a separate instance with npm run start -w @rental/web for the web service.
CMD ["npm", "run", "start", "-w", "@rental/api"]

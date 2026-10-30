FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install
COPY . .
RUN npm run build
ENV NODE_ENV=production
CMD ["node", "dist/cli.js", "--config", "examples/config.demo.yaml"]

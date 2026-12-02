FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY db ./db
COPY drizzle ./drizzle
COPY shared ./shared
COPY scripts/menu-template.html scripts/interludio-template.html ./scripts/
COPY menu.json interludio.json admin.html index.html carta.css carta.js interludio.css interludio.js admin.js ./
COPY img ./img
COPY public ./public
ENV NODE_ENV=production
CMD ["node", "server/railway.js"]

FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

# Create secrets directory with correct ownership
RUN mkdir -p /app/secrets \
 && chown -R node:node /app/secrets

# Copy key with correct ownership
COPY --chown=node:node key.json /app/secrets/key.json

COPY server.js ./

EXPOSE 3000

USER node

CMD ["node", "server.js"]

# Use a minimal Node.js runtime
FROM node:20-alpine

# Create app directory
WORKDIR /app

# Install dependencies first (better layer caching)
COPY package.json package-lock.json* ./
RUN npm install --omit=dev

# Copy application code
COPY server.js ./

# App runs on 3000 inside the container
EXPOSE 3000

# Run as non-root for security
USER node

# Start the server
CMD ["node", "server.js"]

FROM node:20-bookworm AS frontend-builder

WORKDIR /app

COPY package*.json ./
COPY frontend/package*.json frontend/
RUN npm ci --prefix frontend

COPY frontend frontend
RUN npm run build --prefix frontend

FROM node:20-bookworm AS production

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000
ENV DATA_DIR=/data

COPY package*.json ./
COPY backend/package*.json backend/
RUN npm ci --omit=dev --prefix backend

COPY backend backend
COPY --from=frontend-builder /app/frontend/dist frontend/dist

RUN mkdir -p /data

EXPOSE 5000

CMD ["npm", "run", "start", "--prefix", "backend"]

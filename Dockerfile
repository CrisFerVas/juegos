FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY index.html manifest.webmanifest sw.js ./
COPY css ./css
COPY js ./js
COPY icons ./icons
COPY vendor ./vendor
COPY tutoriales ./tutoriales
COPY server ./server
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 3000
# El alojamiento reinicia el contenedor si la API o la base de datos dejan de responder
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" || exit 1
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]

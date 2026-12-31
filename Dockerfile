FROM node:26-alpine
ENV NODE_ENV=production WONDERWALL_DATA=/data
WORKDIR /app
COPY package.json LICENSE ./
# The only package, and only for "use": "anthropic"
RUN npm install --omit=dev --no-audit --no-fund --no-package-lock --no-save @anthropic-ai/sdk@^1.25.0 && npm cache clean --force && mkdir /data && chown node:node /data
COPY bin bin
COPY src src
COPY public public
COPY words words
USER node
VOLUME /data
EXPOSE 3500
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO- "http://127.0.0.1:${WONDERWALL_PORT:-3500}/health" || exit 1
ENTRYPOINT ["node", "bin/wonderwall.js"]

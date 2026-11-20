# Optional: run Ramshala in a container (the AWS stack in infra/ does not need Docker).
FROM node:22-bookworm-slim
WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev --no-audit --no-fund
COPY server/src server/src
COPY server/scripts/admin.js server/scripts/seed-demo.js server/scripts/
COPY public public
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem server/certs/rds-global-bundle.pem
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
USER node
WORKDIR /app/server
CMD ["node", "src/index.js"]

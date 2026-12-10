FROM node:22.22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN ffmpeg -hide_banner -encoders 2>&1 | grep -q ' apng ' \
  && ffmpeg -hide_banner -encoders 2>&1 | grep -q ' mjpeg ' \
  && ffmpeg -hide_banner -encoders 2>&1 | grep -q ' libwebp_anim ' \
  && ffmpeg -hide_banner -encoders 2>&1 | grep -q ' libaom-av1 '

COPY package.json package-lock.json ./
RUN npm ci --include=dev

COPY --chown=node:node . .
ARG REBUR_DEPLOY_ENV=production
ENV REBUR_DEPLOY_ENV=${REBUR_DEPLOY_ENV}
RUN npm run build && chown -R node:node /app

USER node
EXPOSE 3000
CMD ["npm", "start"]

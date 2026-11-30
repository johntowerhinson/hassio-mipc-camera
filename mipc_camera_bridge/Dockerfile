ARG BUILD_FROM
FROM ${BUILD_FROM}

# Node.js runtime + ffmpeg + npm (for installing dependencies)
RUN apk add --no-cache nodejs npm ffmpeg

# App code and the run script
COPY rootfs /
RUN chmod a+x /run.sh \
  && cd /app && npm install --omit=dev --no-audit --no-fund \
  && apk del npm

CMD [ "/run.sh" ]

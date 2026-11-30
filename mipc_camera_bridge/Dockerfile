ARG BUILD_FROM
FROM ${BUILD_FROM}

# Node.js runtime + ffmpeg
RUN apk add --no-cache nodejs ffmpeg

# App code and the run script
COPY rootfs /
RUN chmod a+x /run.sh

CMD [ "/run.sh" ]

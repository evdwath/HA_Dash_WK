ARG BUILD_FROM=ghcr.io/home-assistant/aarch64-base-python:3.12-alpine3.20
FROM $BUILD_FROM

WORKDIR /app

RUN pip install --no-cache-dir aiohttp==3.11.11 websockets==14.2

COPY run.sh /run.sh
COPY app/ /app/

RUN chmod a+x /run.sh

CMD ["/run.sh"]

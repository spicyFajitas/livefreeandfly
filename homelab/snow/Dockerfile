FROM python:3.12-slim-trixie@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS dependencies
COPY snow/requirements.txt /requirements.txt
RUN python -m pip install --only-binary=:all: --no-cache-dir --target /opt/snow-packages -r /requirements.txt

FROM dhi.io/python:3.12-debian13@sha256:fd93891d96c99db39486ecabe5e933d8d7c38e55d8264f4970eb033d3112ed11
WORKDIR /app
COPY --from=dependencies /opt/snow-packages /opt/snow-packages
COPY LICENSE ./
COPY snow/ snow/
COPY homelab/snow/forecast.py ./
ENV SNOW_WORK=/snow SNOW_REGIONS=tahoe,michigan OPENBLAS_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=/opt/snow-packages
USER 1000:1000
WORKDIR /app/snow
RUN ["python3", "-c", "from tahoe_snow import pipeline, config; assert len(config.REGIONS) == 2"]
WORKDIR /app
CMD ["python3", "-u", "forecast.py", "."]

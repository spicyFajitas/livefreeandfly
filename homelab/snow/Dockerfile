FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
WORKDIR /app
COPY snow/requirements.txt snow/
RUN python -m pip install --only-binary=:all: --no-cache-dir -r snow/requirements.txt
COPY LICENSE ./
COPY snow/ snow/
COPY homelab/snow/forecast.py ./
ENV SNOW_WORK=/snow SNOW_REGIONS=tahoe,michigan OPENBLAS_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1
RUN cd snow && python -c "from tahoe_snow import pipeline, config; assert len(config.REGIONS)==2"
USER 1000:1000
CMD ["python", "-u", "forecast.py", "."]

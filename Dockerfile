FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc build-essential && \
    rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ backend/
COPY app.js detector.js fileParser.js index.html styles.css ./
COPY modules/ modules/
# Real corpus lives in backend/data (784MB). The root data/ dir is a tiny test DB.
COPY backend/data/ data/

ENV PYTHONPATH=/app/backend
EXPOSE 8000

# server.py lives at /app/backend/server.py and config resolves the DB from
# backend/data/gebo_arabic.db, so uvicorn must import "server", not "backend.server".
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]

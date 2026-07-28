# GEBO Smart Text Suite v3.0

Arabic & English plagiarism detection + AI content detection. Production-grade backend with ML-powered analysis.

## Quick Start

```bash
# 1. Install dependencies
cd backend
python -m pip install -r requirements.txt

# 2. Start the server
python server.py

# 3. Open browser
# http://localhost:8000
```

## Features

- **Arabic Plagiarism Detection** — Winnowing algorithm (Turnitin-style), BM25 inverted index, fingerprint matching
- **AI Content Detection** — 12-feature ML classifier (RandomForest) + heuristic fallback, works for Arabic & English
- **Web Search Integration** — SearXNG, DuckDuckGo, Semantic Scholar, Google Scholar
- **Bilingual Support** — Full Arabic & English NLP pipelines
- **Real-time Analysis** — Client-side detection + server-side DB/web search

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/analyze` | POST | Fast DB-only analysis |
| `/api/analyze-full` | POST | Full analysis (DB + web search) |
| `/api/upload` | POST | Upload & analyze document |
| `/api/web-search` | POST | Search web for matching content |
| `/api/search-scholar` | POST | Search academic papers |
| `/api/compare-url` | POST | Compare text against a URL |
| `/api/stats` | GET | Database statistics |
| `/api/health` | GET | Health check |
| `/api/metrics` | GET | Performance metrics |
| `/api/docs` | GET | API documentation (Swagger) |

## Configuration

Create `.env` file in project root:

```env
# SearXNG instance (for web search)
SEARXNG_URL=http://localhost:8080

# CORS origins (comma-separated)
ALLOWED_ORIGINS=http://localhost:8000,https://yourdomain.com

# Log level: DEBUG, INFO, WARNING, ERROR
LOG_LEVEL=INFO

# Environment: development, production
ENV=development
```

## Database Population

To expand the plagiarism database with Arabic Wikipedia content:

```bash
cd backend
python scripts/populate_corpus.py
```

This will crawl Arabic Wikipedia and add 10,000+ snippets to the database.

## ML Model Training

To retrain the AI detection model with custom data:

```bash
cd backend
python scripts/train_ai_model.py
```

The model uses a 12-feature Random Forest classifier trained on synthetic data. For production use, replace with real labeled datasets.

## Architecture

```
backend/
├── server.py              # FastAPI server
├── models/
│   ├── database.py        # SQLite + inverted index (BM25)
│   ├── arabic_nlp.py      # Arabic NLP (stemming, normalization)
│   ├── english_nlp.py     # English NLP
│   ├── ai_detector.py     # AI detection (heuristic + ML)
│   ├── ml_ai_model.py     # ML model (RandomForest)
│   ├── fingerprinting.py  # Winnowing algorithm
│   ├── similarity.py      # Similarity engine
│   ├── scholar_apis.py    # Semantic Scholar / Google Scholar
│   ├── security.py        # Rate limiting, input validation
│   └── logging_config.py  # Structured logging
├── crawlers/
│   └── arabic_crawler.py  # Arabic web crawler
├── scripts/
│   ├── populate_corpus.py # Database population
│   └── train_ai_model.py  # ML model training
└── tests/                 # Unit tests (54 tests)
```

## Running Tests

```bash
cd backend
python -m pytest tests/ -v
```

## Production Deployment

```bash
# Set environment
export ENV=production
export ALLOWED_ORIGINS=https://yourdomain.com

# Run with multiple workers
uvicorn server:app --host 0.0.0.0 --port 8000 --workers 4

# Or with gunicorn
gunicorn server:app -w 4 -k uvicorn.workers.UvicornWorker --bind 0.0.0.0:8000
```

## Performance

- **Inverted Index**: BM25-ranked search replaces full table scans
- **WAL Mode**: SQLite concurrent reads enabled
- **GZip Compression**: Middleware enabled for responses > 1KB
- **Rate Limiting**: 60 requests/minute per IP
- **Caching**: Search results cached for 24 hours

## License

MIT

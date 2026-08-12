# GEBO Smart Text Suite v3.0 — Technical Audit Report

**Date:** 2026-08-10
**Auditor:** AI Engineering Review
**Scope:** Full-stack codebase, security, Arabic NLP, plagiarism engine, AI detection, deployment
**Classification:** Pre-sale readiness audit

---

## 1. Executive Summary

GEBO is an ambitious, feature-rich bilingual (Arabic-first) plagiarism + AI-content detection suite. The core architecture is sound: Winnowing fingerprinting, BM25 inverted index, a 16-feature RandomForest AI detector, Quran/Hadith/poetry exclusion, WebSocket streaming, and a polished RTL Arabic UI.

**It is NOT ready to sell.** Five critical issues block production release:

1. **Authentication is effectively not enforced** — every modifying/admin endpoint is open.
2. **TLS verification is disabled** in multiple network paths (MITM risk + privacy leak).
3. **The Docker image cannot boot** (module path mismatch).
4. **The reference corpus is polluted with synthetic/garbled data** (accuracy risk).
5. **The ML "AI detection" model is never actually loaded** — the app silently falls back to heuristic phrase-matching.

Fixes for all five are required before any commercial deployment. A prioritized roadmap is in §11.

---

## 2. Critical Issues

### CRIT-1 — Authentication is not enforced (Security)
- `auth.py:392` provides a correct `require_auth(role)` dependency, but **only `GET /api/auth/me` uses it**.
- These are all **unauthenticated**: `POST /api/prediction/train`, `/api/prediction/retrain`, `/api/prediction/evaluate`, `/api/prediction/benchmark`, `/api/bulk-add`, `/api/sources/add`, `/api/upload`, `/api/crawl`, `/api/compare-url`, `/api/db/index-text`, `/api/web-search`, `/api/search-web`, `/api/search-scholar`, `POST /api/analyze*`.
- **Impact:** Anyone who can reach the server can retrain models, modify the 784MB corpus, upload documents, trigger crawls, and consume paid search-engine quota. Pickle deserialization on `/api/prediction/train` + no auth = **remote code execution surface**.
- **Fix:** Apply `Depends(require_auth())` to all mutating/admin routes; keep read-only analysis public (or gate behind an API key via `APIKeyManager`).

### CRIT-2 — TLS certificate verification disabled (Security)
- `server.py:753` `_fetch_page_text` uses `ssl._create_unverified_context()` → MITM on every fetched URL (web-search, compare-url).
- `server.py:844` `_search_web_sync` uses an unverified context for SearXNG/CrossRef/DDG.
- `server.py:592` `_compare_url_sync` sets `verify_mode = CERT_NONE`.
- `web_search_worker.py:28-30` disables verification for all worker traffic.
- **Impact:** All outbound web traffic is vulnerable to man-in-the-middle interception and modification; search results and page text can be tampered with, poisoning analysis results.
- **Fix:** Use `ssl.create_default_context()`; only fall back to relaxed verification behind an explicit env flag (`ALLOW_INSECURE_SSL=1`).

### CRIT-3 — Docker image cannot boot (Deployment)
- `Dockerfile:17` sets `ENV PYTHONPATH=/app/backend`, `COPY backend/ backend/` puts `server.py` at `/app/backend/server.py`, but `Dockerfile:20` runs `uvicorn backend.server:app` which resolves to `/app/backend/backend/server.py` (does not exist).
- **Fix:** `CMD ["uvicorn", "server:app", ...]`.

### CRIT-4 — Corpus polluted with synthetic, multilingual-garbled content (Accuracy)
- `scripts/bulk_insert.py`, `generate_snippets.py`, `populate_corpus.py` insert synthetic template rows targeting 100k+ snippets; templates contain Hebrew/Chinese/English fragments mixed into Arabic (e.g., `الالسياسية`, `Thương`, `综上所述`).
- The 784MB `backend/data/gebo_arabic.db` is largely generated text.
- **Impact:** False-positive plagiarism matches against meaningless templates; bloated DB and Docker image; poisoned inverted index.
- **Fix:** Delete synthetic rows (`source_type='synthetic'` / template hashes), re-seed with real Arabic sources, and gate synthetic generation behind a dev-only flag.

### CRIT-5 — ML AI-detection model is never loaded (Accuracy)
- `PredictionEngine.load_latest()` (`prediction_engine.py:450`) requires `MODELS_DIR/manifest.json`. `MODELS_DIR` = `data/models` (root `data/`). The trained artifact lives at `backend/data/ml_ai_model.pkl`, and no `manifest.json` exists anywhere.
- `services.py:50` logs `"No pre-trained prediction engine found. Using heuristic fallback."`
- **Impact:** The advertised "ML classifier" is actually a hardcoded transition-phrase matcher with a handful of heuristics. Real LLM output that avoids the phrase list passes undetected.
- **Fix:** Wire the MLAIModel pickle into the prediction engine (build a manifest or load directly) and mark trained.

### CRIT-6 — DB path inconsistency (Correctness)
- `config.py:7` → `DATA_DIR = backend/../data` (root `data/`, 417KB / 38 sources).
- `database.py`/`inverted_index.py` default `db_path="data/gebo_arabic.db"` (CWD-relative).
- The real corpus is `backend/data/gebo_arabic.db` (784MB / 3,071 sources / 412k snippets) — used by Docker, **not** by local runs.
- **Impact:** Local analysis runs against a tiny test corpus; results differ drastically between local and Docker. `backend/data/gebo.db` is a 0-byte dead stub.
- **Fix:** Resolve all paths from `config.py`; document which DB is authoritative; delete the stub.

### CRIT-7 — Runtime crashes (Correctness)
- `server.py:828` & `:1034` use `_time.time()` but the module is imported as `time` → **`NameError` on every repeat web search within the 600s cache window**. Confirmed in `logs/gebo.log`.
- `server.py:892` calls `unified_search.search_all(queries[:2], max_results=10)` but the signature is `search_all(queries)` → **TypeError** (silently swallowed, kills the UnifiedWebSearch fallback). Confirmed in logs.
- `server.py:341` `asyncio.get_event_loop()` is deprecated (Python 3.12+ emits `DeprecationWarning`; fails on 3.14 in some paths).
- **Fix:** use `time.time()`; drop the bad kwarg; use `asyncio.get_running_loop()`.

---

## 3. Major Issues

1. **Fire-and-forget background indexing** (`server.py:376`, `:453`, `:1619`) — `asyncio.create_task(_safe_index_text(...))` with no exception handling, dedup, or backpressure; concurrent index writes on a 784MB SQLite DB.
2. **Multi-worker in-memory state** — TF-IDF index, `_sim_cache`, `_search_cache`, and token buckets are per-process; `--workers 2` gives duplicate memory and inconsistent results.
3. **No OCR** — scanned PDFs and images are rejected (`server.py:1063`); no tesseract/easyocr anywhere; AGENTS.md requirement unmet.
4. **Client-side XSS surface** — `modules/reports.js` builds HTML with string-concatenated `onclick="copyCitation('...')"` and `innerHTML`; `app.js` renders source titles/URLs with inconsistent escaping. A malicious web-search result can inject HTML/JS.
5. **SearXNG proxy is an open relay** — `searxng_proxy.py` binds `0.0.0.0:8080`, `Access-Control-Allow-Origin: *`, no auth/rate limit → consumes API keys and enables abuse.
6. **JWT secret is non-persistent** (`auth.py:34-47`) — random key per boot; all sessions die on restart; multi-worker tokens incompatible.
7. **No server/route tests** — only NLP/fingerprint/semantic unit tests (~150); zero tests for the 32 endpoints, auth, SSRF, upload, XSS.
8. **`/api/metrics`, `/api/search-config`, `/api/prediction/*`** expose internals publicly.
9. **Index/query tokenization mismatch** — `build_index.py` tokenizes independently of `arabic_nlp.py` normalization → silent recall loss.
10. **PyPDF2 3.0.1** — old, known parsing CVEs; upgrade to `pypdf >= 4`.
11. **README stale** — claims "54 tests" (actual ~150), "12-feature model" (actual 16), omits ~22 endpoints, no OCR/security docs.
12. **`event_loop` pytest fixture deprecated** (will break on pytest-asyncio 1.0).

---

## 4. Arabic NLP Review

**Present (good):**
- Unicode normalization (alef/hamza/maqsura variants), tatweel removal, tashkeel removal, lam-alef ligatures, zero-width chars.
- Custom light Arabic stemmer, stop-word lists, tokenizer.
- Quran verse database, hadith corpus, poetry detection — excellent for exclusion.

**Missing (per Phase 2 requirements):**
- **No morphological analysis / lemmatization** — only light prefix/suffix stripping. No Farasa/CAMeL/Qalsadi.
- **No Named Entity Recognition** of production quality (custom regex only).
- **No POS tagging**, no diacritic-aware tokenization, no dialect handling.
- Sentence segmentation is regex-based and misses Arabic quote styles.

**Recommendation:** Integrate CAMeL Tools for morphology/POS/NER; add a proper Arabic sentence splitter; unify tokenization between indexer and analyzer.

---

## 5. Plagiarism Engine Review

**Strengths:** Winnowing (shingle 5, window 4, multi-granularity [3,5,7]), BM25 retrieval, RapidFuzz fuzzy matching, TF-IDF+SVD cosine, chapter/paragraph/sentence analysis, citation/reference validation, Quran/hadith/poetry exclusion.

**Weaknesses:**
- No contextual/embedding similarity (only lexical SVD) → paraphrases with zero lexical overlap are missed.
- No cross-encoder re-ranking.
- Synthetic corpus poisoning directly degrades precision.
- Verdict threshold fixed at 15% (not calibrated to corpus quality).

**Recommendation:** Add Arabic sentence-transformer embeddings (CAMeL-BERT / AraBERT) as a dense retrieval layer; hybrid BM25+dense + cross-encoder re-rank; clean corpus; calibrate thresholds.

---

## 6. AI-Generated Text Detection Review

**Weaknesses (accuracy-critical):**
- The "ML model" path is dead (CRIT-5) → pure heuristic operation.
- `train_ai_model.py` trains on **synthetic templates generated by the same heuristics** → model learns template artifacts, not real distributions.
- Hardcoded 45% AI threshold; no calibration; no perplexity/burstiness features from real LLMs.
- No ensemble beyond RF+heuristics.

**Recommendation:** Retrain on real labeled Arabic data (Arabic-MGT, AR-DiT, RoFT-style); add log-perplexity + rank-based features; isotonic calibration; multi-model ensemble; expose confidence intervals.

---

## 7. Document Processing Review

- **Supported:** PDF (PyPDF2), DOCX, TXT/MD server-side; client-side pdf.js/mammoth for DOCX/ODT/RTF/HTML/TXT.
- **Not supported:** OCR (scanned PDFs/images), legacy `.doc`, tables, mixed Arabic-English layout, headers/footers on short docs.
- Scanned PDF upload returns 422 with a clear message but analysis silently treats image-only uploads as "no plagiarism" risk.

---

## 8. Performance Review

- 784MB SQLite dominates memory/IO/index-build/Docker-image size.
- TF-IDF 15,000 features + SVD(300) per worker.
- `get_stats()` (used by health + every `/api/stats`) aggregates over large tables on every call.
- Web searches run synchronously in executors (fine) but duplicate caches across workers.
- No pagination beyond basic limit/offset on `/api/sources`; no streaming for >10MB (hard 10MB cap is fine).

---

## 9. Security Review Summary

| Area | Status |
|---|---|
| SQL injection | Low risk — parameterized queries throughout |
| XSS | **High risk** — inconsistent escaping in `app.js`/`reports.js` |
| CSRF | N/A (bearer tokens, no cookies) |
| File upload | Extension/MIME allowlist + 10MB cap; no magic-byte check; PyPDF2 CVEs |
| SSRF | Protector exists (`security.py:18`) but bypassed in `_fetch_page_text`/`_compare_url_sync`/worker |
| Prompt injection | Basic patterns only; external text flows into analysis |
| RCE | Pickle load + **unauthenticated** `/api/prediction/train` |
| AuthN/AuthZ | **Effectively absent** (CRIT-1) |
| Secrets | No hardcoded secrets found; JWT secret non-persistent |
| Rate limiting | Global per-IP token bucket; heavy endpoints not separately limited |
| Session | JWT in localStorage → XSS = token theft |

---

## 10. UI/UX Review

**Strengths:** RTL, dark/light themes, glassmorphism, Noto Kufi/Naskh fonts, WebSocket progress, verdict gauges, citation copy, JSON/HTML/PDF export, interactive HTML report.
**Weaknesses:** `alert()` fallbacks; no pagination on sources; history is localStorage-only with no re-analysis; CDN libraries break offline; minimal ARIA.

---

## 11. Prioritized Roadmap

### P0 — Ship-blockers (do first)
1. Enforce auth on all mutating/admin routes + persist `JWT_SECRET_KEY`.
2. Re-enable TLS verification; route all fetches through SSRF-protected, verified contexts.
3. Fix Dockerfile entrypoint.
4. Fix runtime crashes (`_time`, `search_all`).
5. Clean synthetic rows from the corpus; gate synthetic generation behind a flag.
6. Wire the ML model so AI detection is real.
7. Fix DB path consistency.
8. Harden client-side HTML rendering (single escaping utility).

### P1 — Accuracy
9. CAMeL Tools morphology (root/lemma/POS/NER).
10. Arabic sentence-transformer embeddings + hybrid retrieval + cross-encoder re-rank.
11. Retrain AI detector on real labeled Arabic data with calibration.
12. Unify indexer/analyzer tokenization.

### P2 — Platform
13. OCR (Tesseract Arabic) for scanned PDFs/images.
14. Route/security tests; migrate to Postgres or partition SQLite; Redis cache; upgrade PyPDF2→pypdf; paginate `/api/sources`; protect SearXNG proxy; update README; remove deprecated fixture.

---

## 12. Accuracy Assessment (Scientific)

- **Plagiarism detection:** Good structural coverage (fingerprints, BM25, fuzzy, TF-IDF). Numerical accuracy is **unmeasurable today** because the reference corpus is synthetic and the DB used locally differs from production. After corpus cleanup + tokenization unification, run a labeled evaluation set (verbatim, near-verbatim, paraphrase, original) to quantify precision/recall.
- **AI detection:** Currently **heuristic-only** in practice (model not loaded, trained on synthetic data). Not defensible as "ML detection." Must retrain on real labeled Arabic corpora before selling this feature as AI-based.

---

## 13. Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Unauthenticated RCE (pickle+train) | High | Critical | Auth on train endpoints; forbid pickle from API |
| Corpus false positives | High | High | Synthetic cleanup + real corpus |
| MITM on fetched pages | Medium | High | Verified TLS everywhere |
| Docker broken | Certain | High | Fix CMD + add CI smoke test |
| AI-detection false claims | High | Legal/reputational | Retrain + document capabilities |

---

*This audit was produced from full source review. Line numbers refer to the current codebase; they may shift after remediation.*

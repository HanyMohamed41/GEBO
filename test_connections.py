"""Test all web connections for GEBO Smart Text Suite"""
import urllib.request
import ssl
import json
import time

ctx = ssl._create_unverified_context()

def test_url(name, url, timeout=10):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'GEBO-Test/1.0'})
        resp = urllib.request.urlopen(req, timeout=timeout, context=ctx)
        status = resp.getcode()
        data = resp.read(500).decode('utf-8', errors='ignore')
        return f"[OK] {name} (HTTP {status}) - {len(data)} bytes"
    except Exception as e:
        err = str(e)[:80]
        return f"[FAIL] {name} - {err}"

print("=" * 70)
print("  GEBO Smart Text Suite - Connection Test Report")
print("=" * 70)

# === CDN / Frontend Dependencies ===
print("\n--- CDN / Frontend Dependencies ---")
print(test_url("Google Fonts API", "https://fonts.googleapis.com/css2?family=Noto+Kufi+Arabic"))
print(test_url("Mammoth.js CDN", "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js"))
print(test_url("PDF.js CDN", "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"))
print(test_url("html2pdf.js CDN", "https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"))
print(test_url("PDF.js Worker", "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"))

# === Academic/Search APIs ===
print("\n--- Academic/Search APIs ---")
print(test_url("OpenAlex API", "https://api.openalex.org/works?per_page=1&search=test"))
print(test_url("CrossRef API", "https://api.crossref.org/works?rows=1&query=test"))
print(test_url("Semantic Scholar API", "https://api.semanticscholar.org/graph/v1/paper/search?query=test&limit=1&fields=title"))

# === Search Engines (for plagiarism web search) ===
print("\n--- Search Engines ---")
print(test_url("SearXNG Public (sapti.me)", "https://search.sapti.me/search?q=test&format=json", timeout=12))
print(test_url("SearXNG Public (ononoki)", "https://search.ononoki.org/search?q=test&format=json", timeout=12))
print(test_url("DuckDuckGo HTML", "https://html.duckduckgo.com/html/", timeout=8))
print(test_url("Google Search", "https://www.google.com/search?q=test&hl=ar", timeout=8))
print(test_url("Bing Search", "https://www.bing.com/search?q=test&setlang=ar", timeout=8))
print(test_url("Brave Search HTML", "https://search.brave.com/search?q=test", timeout=8))

# === CORS Proxy (used by client-side detection) ===
print("\n--- Client-Side Web Proxy ---")
print(test_url("CORS Proxy (corsproxy.io)", "https://corsproxy.io/?https://httpbin.org/get", timeout=8))

# === Local Services ===
print("\n--- Local Services (will fail if not running) ---")
print(test_url("SearXNG Local Proxy", "http://localhost:8080/healthz", timeout=3))
print(test_url("Backend Server", "http://localhost:8000/api/health", timeout=3))

print("\n" + "=" * 70)
print("  Test Complete")
print("=" * 70)

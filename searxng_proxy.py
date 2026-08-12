"""
SearXNG-compatible search proxy for GEBO Smart Text Suite.
Aggregates results from multiple search engines.
Run: python searxng_proxy.py
API: GET http://localhost:8080/search?q=QUERY&format=json

Security (v3.1): SSL verification is enabled by default.
Set SSL_VERIFY_OVERRIDE=false only for corporate proxy environments with
self-signed certificates. Never disable in production.
"""

from http.server import HTTPServer, BaseHTTPRequestHandler
import urllib.parse
import httpx
import json
import time
import sys
import ssl
import re
import os
from concurrent.futures import ThreadPoolExecutor, as_completed

from bs4 import BeautifulSoup

PORT = 8080
TIMEOUT = 10

# SSL verification: enabled by default — disable only via explicit env override
SSL_VERIFY = os.environ.get("SSL_VERIFY_OVERRIDE", "true").lower() not in ("false", "0", "no")

HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ar,en;q=0.9',
}

# Brave Search API key (free tier: 2000 queries/month)
# Set BRAVE_API_KEY in environment or .env to use structured API
BRAVE_API_KEY = os.environ.get('BRAVE_API_KEY', '')



def search_brave(query):
    results = []
    # Try structured API first if key is available
    if BRAVE_API_KEY:
        try:
            with httpx.Client(timeout=TIMEOUT, follow_redirects=True, verify=SSL_VERIFY) as client:
                r = client.get(
                    'https://api.search.brave.com/res/v1/web/search',
                    params={'q': query, 'count': 10, 'search_lang': 'ar'},
                    headers={
                        'Accept': 'application/json',
                        'Accept-Encoding': 'gzip',
                        'X-Subscription-Token': BRAVE_API_KEY,
                    }
                )
                if r.status_code == 200:
                    data = r.json()
                    for item in data.get('web', {}).get('results', []):
                        url = item.get('url', '')
                        title = item.get('title', '')
                        description = item.get('description', '')
                        if url and title:
                            results.append({
                                'url': url,
                                'title': title[:200],
                                'content': description[:500],
                                'engines': ['brave'],
                            })
                    if results:
                        return results
        except Exception as e:
            print(f"[brave_api] {e}")

    # Fallback: HTML scraping
    try:
        with httpx.Client(timeout=TIMEOUT, follow_redirects=True, headers=HEADERS, verify=SSL_VERIFY) as client:
            r = client.get('https://search.brave.com/search', params={'q': query})
            if r.status_code == 429:
                time.sleep(3)
                r = client.get('https://search.brave.com/search', params={'q': query})
            if r.status_code == 200:
                soup = BeautifulSoup(r.text, 'html.parser')
                for a in soup.find_all('a', href=True):
                    href = a['href']
                    if (href.startswith('http')
                            and 'brave.com' not in href
                            and 'bing.com' not in href
                            and len(href) > 20):
                        title = a.get_text(strip=True)
                        if len(title) > 5:
                            results.append({
                                'url': href,
                                'title': title[:200],
                                'content': '',
                                'engines': ['brave'],
                            })
    except Exception as e:
        print(f"[brave] {e}")
    return results


def search_google(query):
    results = []
    try:
        with httpx.Client(timeout=TIMEOUT, follow_redirects=True, headers=HEADERS, verify=SSL_VERIFY) as client:
            r = client.get('https://www.google.com/search', params={'q': query, 'hl': 'ar', 'num': 10})
            if r.status_code == 200:
                soup = BeautifulSoup(r.text, 'html.parser')
                # Google consent check
                if 'consent' in r.text.lower() and len(r.text) < 5000:
                    return results
                # Try multiple selector patterns
                for a in soup.find_all('a', href=True):
                    href = a['href']
                    if '/url?q=' in href:
                        actual = href.split('/url?q=')[1].split('&')[0]
                        if actual.startswith('http') and 'google' not in actual:
                            title = a.get_text(strip=True)
                            if len(title) > 5:
                                results.append({
                                    'url': actual,
                                    'title': title[:200],
                                    'content': '',
                                    'engines': ['google'],
                                })
                    elif href.startswith('http') and 'google' not in href and 'gstatic' not in href:
                        title = a.get_text(strip=True)
                        if len(title) > 15 and not any(x in href for x in ['google.com', 'schema.org', 'w3.org']):
                            results.append({
                                'url': href,
                                'title': title[:200],
                                'content': '',
                                'engines': ['google'],
                            })
    except Exception as e:
        print(f"[google] {e}")
    return results


def search_bing(query):
    results = []
    try:
        with httpx.Client(timeout=TIMEOUT, follow_redirects=True, headers=HEADERS, verify=SSL_VERIFY) as client:
            r = client.get('https://www.bing.com/search', params={'q': query, 'setlang': 'ar'})
            if r.status_code == 200:
                soup = BeautifulSoup(r.text, 'html.parser')
                for a in soup.find_all('a', href=True):
                    href = a['href']
                    if (href.startswith('http')
                            and 'bing.com' not in href
                            and 'microsoft.com' not in href
                            and 'microsofttranslator' not in href):
                        title = a.get_text(strip=True)
                        if len(title) > 15:
                            results.append({
                                'url': href,
                                'title': title[:200],
                                'content': '',
                                'engines': ['bing'],
                            })
    except Exception as e:
        print(f"[bing] {e}")
    return results


def search_duckduckgo(query):
    results = []
    try:
        with httpx.Client(timeout=TIMEOUT, follow_redirects=True, headers=HEADERS, verify=SSL_VERIFY) as client:
            r = client.post('https://html.duckduckgo.com/html/', data={'q': query})
            if r.status_code == 200:
                soup = BeautifulSoup(r.text, 'html.parser')
                for div in soup.select('.result'):
                    a_tag = div.select_one('.result__title a')
                    desc_el = div.select_one('.result__snippet')
                    if a_tag:
                        href = a_tag.get('href', '')
                        if href.startswith('http') and 'duckduckgo' not in href:
                            results.append({
                                'url': href,
                                'title': a_tag.get_text(strip=True),
                                'content': desc_el.get_text(strip=True) if desc_el else '',
                                'engines': ['duckduckgo'],
                            })
    except Exception as e:
        print(f"[duckduckgo] {e}")
    return results


def search_yandex(query):
    results = []
    try:
        with httpx.Client(timeout=TIMEOUT, follow_redirects=True, verify=SSL_VERIFY, headers=HEADERS) as client:
            r = client.get('https://yandex.com/search/', params={'text': query, 'lr': '118'})
            if r.status_code == 200:
                soup = BeautifulSoup(r.text, 'html.parser')
                for a in soup.find_all('a', href=True):
                    href = a['href']
                    if (href.startswith('http')
                            and 'yandex' not in href
                            and 'ya.ru' not in href
                            and len(href) > 20):
                        title = a.get_text(strip=True)
                        if len(title) > 10:
                            results.append({
                                'url': href,
                                'title': title[:200],
                                'content': '',
                                'engines': ['yandex'],
                            })
    except Exception as e:
        print(f"[yandex] {e}")
    return results


def search_ddgs(query):
    results = []
    try:
        try:
            from duckduckgo_search import DDGS
        except ImportError:
            from ddgs import DDGS
        items = DDGS().text(query, max_results=8)
        for item in items:
            url = item.get('href', '')
            title = item.get('title', '')
            body = item.get('body', '')
            if url and title:
                results.append({
                    'url': url,
                    'title': title[:200],
                    'content': body[:500],
                    'engines': ['ddgs'],
                })
    except Exception as e:
        print(f"[ddgs] {e}")
    return results


def search_ddgs_news(query):
    results = []
    try:
        try:
            from duckduckgo_search import DDGS
        except ImportError:
            from ddgs import DDGS
        items = DDGS().news(query, max_results=5)
        for item in items:
            url = item.get('url', '')
            title = item.get('title', '')
            body = item.get('body', '')
            if url and title:
                results.append({
                    'url': url,
                    'title': title[:200],
                    'content': body[:500],
                    'engines': ['ddgs_news'],
                })
    except Exception as e:
        print(f"[ddgs_news] {e}")
    return results


def aggregate_search(query):
    all_results = []

    # Primary: DDGS (most reliable, no rate limiting)
    ddgs_results = search_ddgs(query)
    ddgs_news = search_ddgs_news(query)
    all_results.extend(ddgs_results)
    all_results.extend(ddgs_news)
    if ddgs_results:
        print(f"  [ddgs] {len(ddgs_results)} results")
    if ddgs_news:
        print(f"  [ddgs_news] {len(ddgs_news)} results")

    # Fallback: HTML scraping engines (may be rate-limited)
    if len(all_results) < 3:
        fallback_engines = [search_brave, search_google, search_bing]
        with ThreadPoolExecutor(max_workers=3) as pool:
            futures = {pool.submit(eng, query): eng.__name__ for eng in fallback_engines}
            for future in as_completed(futures, timeout=TIMEOUT + 10):
                try:
                    results = future.result()
                    if results:
                        print(f"  [{futures[future]}] {len(results)} results")
                    all_results.extend(results)
                except Exception as e:
                    print(f"  [{futures[future]}] error: {e}")

    seen = set()
    unique = []
    for r in all_results:
        if r['url'] not in seen:
            seen.add(r['url'])
            unique.append(r)
    return unique


class SearxHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        ts = time.strftime('%H:%M:%S')
        sys.stderr.write(f"[{ts}] {args[0]}\n")

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        params = urllib.parse.parse_qs(parsed.query)

        if parsed.path == '/search':
            query = params.get('q', [''])[0]
            fmt = params.get('format', [''])[0]
            if not query:
                self._json({'query': '', 'results': [], 'number_of_results': 0}, 400)
                return
            print(f"[search] q={query[:60]}")
            t0 = time.time()
            results = aggregate_search(query)
            dt = time.time() - t0
            print(f"[search] done: {len(results)} unique results in {dt:.1f}s")
            self._json({
                'query': query,
                'results': results,
                'number_of_results': len(results),
            })
        elif parsed.path in ('/', '/healthz'):
            self._json({'status': 'ok', 'instance': 'GEBO SearXNG Proxy'})
        else:
            self._json({'error': 'not found'}, 404)

    def _json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Length', len(body))
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    server = HTTPServer(('0.0.0.0', PORT), SearxHandler)
    print(f"SearXNG proxy running on http://localhost:{PORT}")
    server.serve_forever()

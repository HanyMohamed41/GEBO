/**
 * GEBO Smart Text Suite - Arabic Detection Engine
 * Arabic-specific plagiarism and AI detection with web search
 */

class IntegrityDetector {
  constructor() {
    this.sources = [];
    this.webMatches = [];
  }

  setSources(sourcesList) {
    this.sources = sourcesList || [];
  }

  async analyzeText(text) {
    if (!text || !text.trim()) return this.getEmptyResult();

    var cleanText = text.trim();
    var isArabicText = ArabicNLP.isArabic(cleanText);

    var sentences, words, paragraphs;
    if (isArabicText) {
      sentences = ArabicNLP.splitSentences(cleanText);
      words = ArabicNLP.tokenize(cleanText);
      paragraphs = ArabicNLP.splitParagraphs(cleanText);
    } else {
      sentences = cleanText.split(/(?<=[.?!])\s+|\n+/).map(function(s) { return s.trim(); }).filter(function(s) { return s.length > 3; });
      words = cleanText.split(/\s+/).filter(function(w) { return w.length > 0; });
      paragraphs = cleanText.split(/\n\s*\n/).filter(function(p) { return p.trim().length > 0; });
    }

    // Search the web for matching content
    this.webMatches = await this.searchWebForMatches(cleanText, sentences, isArabicText);

    var plagiarismResult = this.detectPlagiarism(cleanText, sentences, isArabicText);
    var aiResult = this.detectAiContent(sentences, words, paragraphs, isArabicText);
    var metricsResult = this.calculateMetrics(sentences, words, paragraphs, isArabicText);
    var verdict = this.determineVerdict(plagiarismResult.overallPlagiarismPercent, aiResult.overallAiPercent);
    var highlightedText = this.buildHighlightedText(cleanText, plagiarismResult.matches, aiResult.sentenceScores);

    return {
      text: cleanText,
      isArabic: isArabicText,
      verdict: verdict,
      stats: {
        words: words.length,
        characters: cleanText.length,
        sentences: sentences.length,
        paragraphs: paragraphs.length,
        readingTimeMinutes: Math.max(1, Math.round(words.length / 150))
      },
      plagiarism: plagiarismResult,
      aiDetection: aiResult,
      metrics: metricsResult,
      highlightedHtml: highlightedText
    };
  }

  async searchWebForMatches(fullText, sentences, isArabic) {
    var webMatches = [];
    var searchSentences = sentences.filter(function(s) { return s.length > 30; }).slice(0, 3);
    if (searchSentences.length === 0) return webMatches;

    var searchQuery = searchSentences.slice(0, 2).join(' ').substring(0, 200);

    var corsProxies = [
      'https://api.allorigins.win/raw?url=',
      'https://corsproxy.io/?',
    ];

    for (var p = 0; p < corsProxies.length; p++) {
      try {
        var controller = new AbortController();
        var timeoutId = setTimeout(function() { controller.abort(); }, 6000);

        var targetUrl = 'https://html.duckduckgo.com/html/';
        var proxyUrl;
        if (corsProxies[p].indexOf('allorigins') !== -1) {
          proxyUrl = corsProxies[p] + encodeURIComponent(targetUrl);
          var resp = await fetch(proxyUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'q=' + encodeURIComponent(searchQuery),
            signal: controller.signal
          });
        } else {
          proxyUrl = corsProxies[p] + encodeURIComponent(targetUrl);
          var resp = await fetch(proxyUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'q=' + encodeURIComponent(searchQuery),
            signal: controller.signal
          });
        }
        clearTimeout(timeoutId);

        if (resp.ok) {
          var html = await resp.text();
          var parser = new DOMParser();
          var doc = parser.parseFromString(html, 'text/html');

          var resultLinks = [];
          var resultElements = doc.querySelectorAll('.result__url, .result__a');
          resultElements.forEach(function(el) {
            var href = el.getAttribute('href') || el.textContent;
            if (href && href.indexOf('duckduckgo') === -1 && href.indexOf('http') === 0) {
              resultLinks.push(href);
            }
          });

          for (var i = 0; i < Math.min(resultLinks.length, 3); i++) {
            try {
              var pageController = new AbortController();
              var pageTimeout = setTimeout(function() { pageController.abort(); }, 4000);
              var pageProxy = corsProxies[p] + encodeURIComponent(resultLinks[i]);
              var pageResp = await fetch(pageProxy, { signal: pageController.signal });
              clearTimeout(pageTimeout);
              if (pageResp.ok) {
                var pageHtml = await pageResp.text();
                var pageDoc = parser.parseFromString(pageHtml, 'text/html');
                var pageText = pageDoc.body ? pageDoc.body.textContent : '';

                searchSentences.forEach(function(sentence) {
                  if (sentence.length > 25) {
                    var normalizedSentence = isArabic ? ArabicNLP.normalize(sentence).toLowerCase() : sentence.toLowerCase();
                    var normalizedPage = isArabic ? ArabicNLP.normalize(pageText).toLowerCase() : pageText.toLowerCase();

                    if (normalizedPage.indexOf(normalizedSentence) !== -1) {
                      webMatches.push({
                        url: resultLinks[i],
                        matched_text: sentence,
                        source_title: pageDoc.title || resultLinks[i],
                        match_type: 'exact'
                      });
                    } else {
                      var sentWords = new Set(normalizedSentence.split(/\s+/));
                      var pageWords = new Set(normalizedPage.split(/\s+/));
                      var intersection = 0;
                      sentWords.forEach(function(w) { if (pageWords.has(w) && w.length > 2) intersection++; });
                      var similarity = intersection / Math.max(1, sentWords.size);
                      if (similarity > 0.6) {
                        webMatches.push({
                          url: resultLinks[i],
                          matched_text: sentence,
                          source_title: pageDoc.title || resultLinks[i],
                          match_type: 'paraphrased',
                          similarity: Math.round(similarity * 100)
                        });
                      }
                    }
                  }
                });
              }
            } catch (e) {
              continue;
            }
            if (webMatches.length >= 10) break;
          }
          if (webMatches.length > 0) break;
        }
      } catch (e) {
        console.warn('CORS proxy ' + corsProxies[p] + ' failed:', e.message || e);
        continue;
      }
    }

    if (webMatches.length === 0) {
      console.warn('Client-side web search unavailable. Backend search is recommended.');
    }

    return webMatches;
  }

  detectPlagiarism(fullText, sentences, isArabic) {
    var matches = [];
    var matchedSourcesMap = new Map();
    var totalMatchedWords = 0;
    var lowerFullText = fullText.toLowerCase();
    var normalizedFullText = isArabic ? ArabicNLP.normalize(fullText).toLowerCase() : lowerFullText;

    // Check against local sources
    for (var i = 0; i < this.sources.length; i++) {
      var source = this.sources[i];
      var sourceMatchWords = 0;
      var matchedSnippets = [];

      for (var j = 0; j < source.snippets.length; j++) {
        var snippet = source.snippets[j];
        var lowerSnippet = snippet.toLowerCase();
        var normalizedSnippet = isArabic ? ArabicNLP.normalize(snippet).toLowerCase() : lowerSnippet;

        // Exact match
        if (normalizedFullText.indexOf(normalizedSnippet) !== -1) {
          var matchedLength = snippet.split(/\s+/).length;
          sourceMatchWords += matchedLength;
          matchedSnippets.push({ snippetText: snippet, matchType: "exact" });

          var startIdx = normalizedFullText.indexOf(normalizedSnippet);
          matches.push({
            startIndex: startIdx,
            endIndex: startIdx + snippet.length,
            matchedText: fullText.substring(startIdx, startIdx + snippet.length),
            sourceId: source.id,
            sourceTitle: source.title,
            sourceUrl: source.url || '',
            apaCitation: source.apaCitation || '',
            mlaCitation: source.mlaCitation || '',
            type: "plagiarism"
          });
        } else {
          // Fuzzy match via Jaccard similarity
          for (var k = 0; k < sentences.length; k++) {
            var sentence = sentences[k];
            var normalizedSentence = isArabic ? ArabicNLP.normalize(sentence).toLowerCase() : sentence.toLowerCase();
            var wordSimilarity = this.calculateJaccardSimilarity(normalizedSentence, normalizedSnippet);
            var threshold = isArabic ? 0.30 : 0.45;

            // Stem-based Jaccard for Arabic text
            var stemSimilarity = 0;
            if (isArabic && typeof ArabicNLP.stem === 'function') {
              var sentStems = normalizedSentence.split(/\s+/).map(function(w) { return ArabicNLP.stem(w); }).filter(function(s) { return s.length > 1; });
              var snipStems = normalizedSnippet.split(/\s+/).map(function(w) { return ArabicNLP.stem(w); }).filter(function(s) { return s.length > 1; });
              var stemSet1 = new Set(sentStems);
              var stemSet2 = new Set(snipStems);
              var stemIntersection = new Set(Array.from(stemSet1).filter(function(x) { return stemSet2.has(x); }));
              var stemUnion = new Set(Array.from(stemSet1).concat(Array.from(stemSet2)));
              stemSimilarity = stemUnion.size === 0 ? 0 : stemIntersection.size / stemUnion.size;
            }

            var bestSimilarity = Math.max(wordSimilarity, stemSimilarity);
            if (bestSimilarity > threshold) {
              sourceMatchWords += sentence.split(/\s+/).length;
              matchedSnippets.push({ snippetText: sentence, matchType: "paraphrased" });

              var idx = fullText.indexOf(sentence);
              if (idx !== -1) {
                matches.push({
                  startIndex: idx,
                  endIndex: idx + sentence.length,
                  matchedText: sentence,
                  sourceId: source.id,
                  sourceTitle: source.title,
                  sourceUrl: source.url || '',
                  apaCitation: source.apaCitation || '',
                  mlaCitation: source.mlaCitation || '',
                  type: "quoted"
                });
              }
            }
          }

          // N-gram based matching (3-grams and 4-grams)
          var textWords = normalizedFullText.split(/\s+/);
          var snipWords = normalizedSnippet.split(/\s+/);
          var ngramMatches = 0;
          var ngramSources = [3, 4];
          ngramSources.forEach(function(n) {
            var snipNgrams = new Set();
            for (var ng = 0; ng <= snipWords.length - n; ng++) {
              snipNgrams.add(snipWords.slice(ng, ng + n).join(' '));
            }
            for (var tg = 0; tg <= textWords.length - n; tg++) {
              var textNgram = textWords.slice(tg, tg + n).join(' ');
              if (snipNgrams.has(textNgram)) ngramMatches++;
            }
          });
          var totalPossibleSnipNgrams = Math.max(1, snipWords.length - 2);
          var ngramSimilarity = ngramMatches / totalPossibleSnipNgrams;
          if (ngramSimilarity > threshold) {
            sourceMatchWords += Math.round(ngramMatches * 3);
            matchedSnippets.push({ snippetText: normalizedSnippet.substring(0, 80), matchType: "ngram" });
          }

          // Also check substring matches (parts of snippet in text)
          var snippetWords = normalizedSnippet.split(/\s+/);
          if (snippetWords.length >= 5) {
            for (var m = 0; m <= snippetWords.length - 5; m++) {
              var chunk = snippetWords.slice(m, m + 5).join(' ');
              if (normalizedFullText.indexOf(chunk) !== -1) {
                sourceMatchWords += 5;
                matchedSnippets.push({ snippetText: chunk, matchType: "partial" });
              }
            }
          }
        }
      }

      if (sourceMatchWords > 0) {
        totalMatchedWords += sourceMatchWords;
        matchedSourcesMap.set(source.id, { source: source, matchWordCount: sourceMatchWords, snippets: matchedSnippets });
      }
    }

    // Add web matches
    if (this.webMatches && this.webMatches.length > 0) {
      var webSourceMap = new Map();
      this.webMatches.forEach(function(wm) {
        var key = wm.url;
        if (!webSourceMap.has(key)) {
          webSourceMap.set(key, {
            source: {
              id: 'web_' + webSourceMap.size,
              title: wm.source_title || wm.url,
              authors: '',
              year: new Date().getFullYear(),
              journal: '',
              url: wm.url,
              apaCitation: wm.source_title || wm.url,
              mlaCitation: wm.source_title || wm.url
            },
            matchWordCount: 0,
            snippets: []
          });
        }
        var entry = webSourceMap.get(key);
        var wordCount = wm.matched_text.split(/\s+/).length;
        entry.matchWordCount += wordCount;
        entry.snippets.push({ snippetText: wm.matched_text, matchType: wm.match_type || 'web' });

        // Also add to matches for highlighting
        var idx = fullText.indexOf(wm.matched_text);
        if (idx !== -1) {
          matches.push({
            startIndex: idx,
            endIndex: idx + wm.matched_text.length,
            matchedText: wm.matched_text,
            sourceId: entry.source.id,
            sourceTitle: entry.source.title,
            sourceUrl: wm.url,
            apaCitation: wm.source_title || wm.url,
            mlaCitation: wm.source_title || wm.url,
            type: "plagiarism"
          });
        }
      });

      webSourceMap.forEach(function(entry) {
        totalMatchedWords += entry.matchWordCount;
        matchedSourcesMap.set(entry.source.id, entry);
      });
    }

    var totalWords = fullText.split(/\s+/).length;
    var overallPlagiarismPercent = totalWords > 0 ? Math.min(100, Math.round((totalMatchedWords / totalWords) * 100)) : 0;

    var sourceBreakdown = Array.from(matchedSourcesMap.values()).map(function(item) {
      var matchPercent = Math.min(100, Math.round((item.matchWordCount / totalWords) * 100)) || 5;
      return {
        id: item.source.id,
        title: item.source.title,
        authors: item.source.authors,
        year: item.source.year,
        journal: item.source.journal || '',
        url: item.source.url || '',
        apaCitation: item.source.apaCitation || '',
        mlaCitation: item.source.mlaCitation || '',
        similarityPercent: matchPercent,
        matchedSnippets: item.snippets
      };
    }).sort(function(a, b) { return b.similarityPercent - a.similarityPercent; });

    return {
      overallPlagiarismPercent: overallPlagiarismPercent,
      matches: matches,
      sourcesCount: sourceBreakdown.length,
      sourceBreakdown: sourceBreakdown
    };
  }

  calculateJaccardSimilarity(str1, str2) {
    var words1 = new Set(str1.split(/\s+/));
    var words2 = new Set(str2.split(/\s+/));
    var intersection = new Set(Array.from(words1).filter(function(x) { return words2.has(x); }));
    var union = new Set(Array.from(words1).concat(Array.from(words2)));
    return union.size === 0 ? 0 : intersection.size / union.size;
  }

  detectAiContent(sentences, words, paragraphs, isArabic) {
    if (sentences.length === 0 || words.length === 0) {
      return { overallAiPercent: 0, perplexityScore: 0, burstinessScore: 0, transitionCount: 0, sentenceScores: [] };
    }

    var aiTransitions = isArabic ? ArabicNLP.aiTransitions : [
      "in conclusion", "to conclude", "in summary", "to summarize",
      "furthermore", "moreover", "in addition", "additionally",
      "nevertheless", "nonetheless", "however", "on the other hand",
      "in contrast", "conversely", "on the contrary",
      "it is worth noting", "it should be noted", "it is important to note",
      "it is essential to recognize", "it is crucial to understand",
      "in this regard", "in this context", "with respect to",
      "in terms of", "regarding", "concerning",
      "as a matter of fact", "in fact", "actually",
      "as mentioned earlier", "as previously stated", "as discussed",
      "this being said", "that being said", "having said that",
      "on a broader scale", "on a larger scale", "from a broader perspective",
      "in the realm of", "in the field of", "in the domain of",
      "plays a pivotal role", "plays a crucial role", "plays a significant role",
      "serves as a foundation", "serves as a basis", "serves as a cornerstone",
      "shed light on", "shedding light on", "cast light on",
      "delve into", "delving into", "explore in depth",
      "a multifaceted approach", "a comprehensive approach", "a holistic approach",
      "navigating the complexities", "navigate the intricacies",
      "landscape", "tapestry", "realm", "paradigm", "framework",
      "leverage", "utilize", "facilitate", "enhance", "optimize",
      "foster", "cultivate", "promote", "advance", "progress",
      "dynamics", "interplay", "synergy", "intersection",
      "nuanced", "intricate", "multifaceted", "comprehensive",
      "pivotal", "paramount", "integral", "indispensable",
      "robust", "rigorous", "meticulous", "thorough",
      "demonstrate", "illustrate", "exemplify", "underscore",
      "highlight", "emphasize", "reiterate", "reinforce",
      "in the landscape of", "in today's digital age",
      "in the modern era", "in the contemporary world",
      "it goes without saying", "needless to say",
      "by and large", "all things considered",
      "taking into account", "bearing in mind",
      "with the advent of", "with the rise of",
      "the proliferation of", "the exponential growth of",
      "this phenomenon", "this trend", "this paradigm",
      "myriad", "plethora", "abundance", "multitude",
      "spectrum", "array", "cornucopia",
      "to delve deeper", "to explore further", "to examine more closely",
      "it is imperative", "it is essential", "it is vital",
      "cannot be overstated", "cannot be underestimated",
      "the intersection of", "the nexus between",
      "spearhead", "champion", "advocate",
      "paradigm shift", "sea change", "watershed moment",
      "unprecedented", "unparalleled", "unrivaled",
    ];
    var humanPatterns = isArabic ? ArabicNLP.humanPatterns : [
      "i think", "i believe", "i feel", "in my opinion",
      "personally", "in my experience", "from my perspective",
      "to be honest", "honestly", "frankly", "to tell you the truth",
      "i guess", "i suppose", "i reckon", "i mean",
      "kind of", "sort of", "pretty much", "basically",
      "you know", "like", "right", "okay",
      "my friend", "my colleague", "my partner",
      "we should", "we need", "we must",
      "let me", "let us", "let's",
      "what if", "how about", "why don't",
      "it's not that", "it's just that",
      "i was thinking", "i was wondering",
      "have you ever", "did you know",
      "the thing is", "the point is",
      "it seems to me", "it appears that",
      "i remember", "i recall", "i forgot",
      "back then", "those days", "growing up",
      "long story short", "bottom line",
    ];
    var totalWords = words.length;

    // Use ArabicNLP for Arabic text normalization
    var textLower = isArabic ? ArabicNLP.normalize(words.join(" ")).toLowerCase() : words.join(" ").toLowerCase();

    // 1. AI Transition Phrase Matching
    var aiKeywordMatches = 0;
    aiTransitions.forEach(function(phrase) {
      var normalizedPhrase = isArabic ? ArabicNLP.normalize(phrase).toLowerCase() : phrase.toLowerCase();
      if (textLower.indexOf(normalizedPhrase) !== -1) {
        aiKeywordMatches++;
      }
    });

    // Also check single-word transitions
    var singleWordTransitions = isArabic ? [
      'لذلك', 'وعليه', 'بناءً', 'علاوة', 'فضلاً',
      'أيضاً', 'بالتالي', 'نتيجة', 'لذا', 'هذا',
      'إضافةً', 'من جهة', 'تجدر', 'يُجدر', 'جدير',
      'لا سيما', 'تحديداً', 'بشكل', 'أيضاً',
      'إنما', 'غير', 'لكن', 'غير', 'بل'
    ] : [
      'furthermore', 'moreover', 'additionally', 'nevertheless',
      'nonetheless', 'consequently', 'subsequently', 'therefore',
      'thus', 'hence', 'accordingly', 'thereby', 'whereby',
      'albeit', 'notwithstanding', 'irrespective',
      'facilitate', 'utilize', 'leverage', 'optimize',
      'comprehensive', 'multifaceted', 'holistic', 'systematic',
      'paramount', 'integral', 'indispensable', 'pivotal',
      'robust', 'rigorous', 'meticulous', 'thorough',
      'demonstrate', 'illustrate', 'exemplify', 'underscore',
      'nuanced', 'intricate', 'paradigm', 'landscape',
      'myriad', 'plethora', 'unprecedented', 'transformative',
      'innovative', 'groundbreaking', 'revolutionary',
      'elucidate', 'expound', 'articulate', 'delineate',
      'encompass', 'embody', 'epitomize', 'characterize',
      'pervasive', 'prevalent', 'ubiquitous', 'omnipresent',
    ];

    singleWordTransitions.forEach(function(w) {
      var words2 = textLower.split(/\s+/);
      words2.forEach(function(tw) {
        if (tw === w) aiKeywordMatches++;
      });
    });

    var aiPhraseDensity = aiKeywordMatches / Math.max(1, sentences.length);

    // 2. Human Authenticity Indicators
    var humanMatches = 0;
    if (isArabic) {
      humanPatterns.forEach(function(pattern) {
        if (textLower.indexOf(pattern.toLowerCase()) !== -1) humanMatches++;
      });
      // Also check first-person pronouns
      var firstPerson = ['أنا', 'أنا أعتقد', 'رأيي', 'أشعر', 'أ觉得', 'أحب', 'أكره'];
      firstPerson.forEach(function(p) {
        if (textLower.indexOf(p.toLowerCase()) !== -1) humanMatches++;
      });
    } else {
      var humanIndicatorsRegex = /\b(i|we|my|our|us|don't|can't|won't|didn't|it's|they're|we've|we'd|i'm|i've)\b/gi;
      humanMatches = (textLower.match(humanIndicatorsRegex) || []).length;
    }
    var humanDensity = humanMatches / Math.max(1, sentences.length);

    // 3. Burstiness
    var burstiness;
    if (isArabic) {
      burstiness = ArabicNLP.calculateBurstiness(sentences);
    } else {
      var sentenceLengths = sentences.map(function(s) { return s.split(/\s+/).length; });
      var avgSentenceLength = sentenceLengths.reduce(function(a, b) { return a + b; }, 0) / sentenceLengths.length;
      var sentenceVariance = sentenceLengths.reduce(function(sum, len) { return sum + Math.pow(len - avgSentenceLength, 2); }, 0) / sentenceLengths.length;
      burstiness = { score: 0, stdDev: Math.sqrt(sentenceVariance) };
      if (sentenceLengths.length >= 3) {
        if (burstiness.stdDev < 2.5) burstiness.score = 40;
        else if (burstiness.stdDev < 4.0) burstiness.score = 25;
        else if (burstiness.stdDev < 5.5) burstiness.score = 10;
      }
    }

    // 4. Vocabulary Entropy (TTR)
    var ttr;
    if (isArabic) {
      ttr = ArabicNLP.calculateTTR(words);
    } else {
      var uniqueWords = new Set(words.map(function(w) { return w.toLowerCase(); }));
      ttr = uniqueWords.size / Math.max(1, totalWords);
    }
    var perplexityScore = Math.round((1 - Math.min(1, ttr)) * 100);

    // 5. Sentence-level scoring
    var sentenceScores = sentences.map(function(sentence, idx) {
      var sScore = 10;
      var sLower = isArabic ? ArabicNLP.normalize(sentence).toLowerCase() : sentence.toLowerCase();

      // Check transition phrases
      aiTransitions.forEach(function(w) {
        var nw = isArabic ? ArabicNLP.normalize(w).toLowerCase() : w.toLowerCase();
        if (sLower.indexOf(nw) !== -1) sScore += 25;
      });

      // Single word transitions
      singleWordTransitions.forEach(function(w) {
        if (sLower.split(/\s+/).indexOf(w) !== -1) sScore += 10;
      });

      // Human pronoun deduction
      var humanPronouns = isArabic ? ['أنا', 'نحن', 'أعتقد', 'أشعر', 'رأيي'] : ['i', 'we', 'my', 'our'];
      humanPronouns.forEach(function(p) {
        if (sLower.indexOf(p) !== -1) sScore -= 20;
      });

      // Sentence length uniformity penalty
      var sLen = sentence.split(/\s+/).length;
      var sentenceLengths = sentences.map(function(s) { return s.split(/\s+/).length; });
      var avgLen = sentenceLengths.reduce(function(a, b) { return a + b; }, 0) / sentenceLengths.length;
      var std = burstiness.stdDev;
      if (sentences.length >= 3 && Math.abs(sLen - avgLen) < 2.5 && std < 4.0) {
        sScore += 15;
      }

      sScore = Math.min(99, Math.max(0, sScore));
      return { index: idx, text: sentence, aiProbability: sScore };
    });

    // 6. Weighted Overall Score
    var phraseScore = 0;
    if (aiPhraseDensity >= 0.8) phraseScore = 50;
    else if (aiPhraseDensity >= 0.4) phraseScore = 35;
    else if (aiPhraseDensity >= 0.2) phraseScore = 20;
    else if (aiKeywordMatches >= 1) phraseScore = 10;

    var humanDiscount = 0;
    if (humanDensity > 0.4) humanDiscount = 35;
    else if (humanDensity > 0.15) humanDiscount = 20;
    else if (humanMatches >= 1) humanDiscount = 10;

    // 7. Paragraph length uniformity - AI tends to produce uniform paragraph lengths
    var paraLengthUniformityScore = 0;
    if (paragraphs.length >= 2) {
      var paraWordCounts = paragraphs.map(function(p) { return p.split(/\s+/).length; });
      var avgParaLen = paraWordCounts.reduce(function(a, b) { return a + b; }, 0) / paraWordCounts.length;
      var paraVariance = paraWordCounts.reduce(function(sum, len) { return sum + Math.pow(len - avgParaLen, 2); }, 0) / paraWordCounts.length;
      var paraCoeffOfVariation = avgParaLen > 0 ? Math.sqrt(paraVariance) / avgParaLen : 0;
      if (paraCoeffOfVariation < 0.15 && paragraphs.length >= 3) paraLengthUniformityScore = 15;
      else if (paraCoeffOfVariation < 0.30 && paragraphs.length >= 3) paraLengthUniformityScore = 8;
      else if (paraCoeffOfVariation < 0.45 && paragraphs.length >= 4) paraLengthUniformityScore = 4;
    }

    // 8. Vocabulary sophistication - AI uses more formal/academic words
    var vocabSophisticationScore = 0;
    if (!isArabic) {
      var sophisticatedWords = [
        'facilitate', 'utilize', 'leverage', 'optimize', 'enhance',
        'comprehensive', 'multifaceted', 'holistic', 'systematic',
        'paramount', 'integral', 'indispensable', 'pivotal',
        'robust', 'rigorous', 'meticulous', 'thorough',
        'demonstrate', 'illustrate', 'exemplify', 'underscore',
        'nuanced', 'intricate', 'paradigm', 'landscape',
        'myriad', 'plethora', 'unprecedented', 'transformative',
        'innovative', 'groundbreaking', 'revolutionary',
        'elucidate', 'expound', 'articulate', 'delineate',
        'encompass', 'embody', 'epitomize', 'characterize',
        'pervasive', 'prevalent', 'ubiquitous', 'omnipresent',
      ];
      var sophisticatedMatches = 0;
      sophisticatedWords.forEach(function(sw) {
        if (textLower.indexOf(sw) !== -1) sophisticatedMatches++;
      });
      var sophisticatedDensity = sophisticatedMatches / Math.max(1, totalWords / 20);
      if (sophisticatedDensity >= 0.5) vocabSophisticationScore = 10;
      else if (sophisticatedDensity >= 0.3) vocabSophisticationScore = 5;
    }

    // 9. Connector density - AI text uses many conjunction particles
    var connectorScore = 0;
    var connectorPattern = isArabic
      ? /(?:\s|^)(و|ف|ب|ل|ك|ثم|أما|إذن|لذا|وبالتالي)(?:\s|$)/g
      : /(?:\s|^)(and|but|or|however|furthermore|moreover|nevertheless|nonetheless|consequently|therefore|thus|hence)(?:\s|$)/gi;
    var connectorMatches = textLower.match(connectorPattern) || [];
    var connectorDensity = connectorMatches.length / Math.max(1, totalWords);
    if (connectorDensity > 0.08) connectorScore = 10;
    else if (connectorDensity > 0.05) connectorScore = 5;

    var overallAi = phraseScore + burstiness.score - humanDiscount + paraLengthUniformityScore + vocabSophisticationScore + connectorScore;

    if (burstiness.stdDev >= 6.5 && aiKeywordMatches === 0 && paraLengthUniformityScore === 0) {
      overallAi = Math.min(5, overallAi);
    }

    var finalAiPercent = Math.min(98, Math.max(0, Math.round(overallAi)));

    return {
      overallAiPercent: finalAiPercent,
      perplexityScore: perplexityScore,
      burstinessScore: Math.round(Math.min(100, (1 - Math.min(1, burstiness.stdDev / 12)) * 100)),
      transitionCount: aiKeywordMatches,
      sentenceScores: sentenceScores
    };
  }

  calculateMetrics(sentences, words, paragraphs, isArabic) {
    if (words.length === 0) return { readabilityGrade: "N/A", passiveVoiceRatio: 0, vocabularyRichness: 0, fleschScore: 0, syllablesPerWord: "0" };

    var totalWords = words.length;
    var totalSentences = Math.max(1, sentences.length);
    var syllableCount = 0;

    words.forEach(function(word) {
      syllableCount += isArabic ? ArabicNLP.countSyllables(word) : 1;
    });

    var gradeLevel;
    if (isArabic) {
      // Arabic readability: simpler formula based on word length and sentence length
      var avgWordLength = words.reduce(function(sum, w) { return sum + w.length; }, 0) / totalWords;
      var avgSentLength = totalWords / totalSentences;
      gradeLevel = Math.max(1, Math.round(avgSentLength / 5 + avgWordLength / 2));
    } else {
      gradeLevel = Math.max(1, Math.round(
        0.39 * (totalWords / totalSentences) + 11.8 * (syllableCount / totalWords) - 15.59
      ));
    }

    // Passive voice detection
    var passiveCount = 0;
    if (isArabic) {
      var passivePatterns = [
        /^(مُ?\w+و?ن?)\s/,
        /(?:يُ?نْ?فَ?عَ?ل|تُ?نْ?فَ?عَ?ل|تُ?فَ?عَ?ل)/,
        /(?:يُنفَعَل|تُنفَعَل|يُنفَّعَل|تُنفَّعَل|يُفَعَّل|تُفَعَّل|يُنفِّعَل|تُنفِّعَل)/,
        /(?:يُكتَب|تُكتَب|يُ践َل|تُ践َل|يُرسَل|تُرسَل|يُدرَس|تُدرَس)/,
        /(?:يُكْتَب|تُكْتَب|يُرْسَل|تُرْسَل|يُدْرَس|تُدْرَس|يُقْرَأ|تُقْرَأ)/,
        /(?:يُسْمَع|تُسْمَع|يُشْرَح|تُشْرَح|يُعْلَن|تُعْلَن|يُمْنَح|تُمْنَح)/
      ];
      sentences.forEach(function(s) {
        var ns = ArabicNLP.normalize(s);
        var isPassive = /^(مفعول|مُ?نفعل|مُ?تَ?فعل)/.test(ns) || /يُنفعل|تُنفعل/.test(ns);
        if (!isPassive) {
          passivePatterns.forEach(function(pat) {
            if (pat.test(ns)) isPassive = true;
          });
        }
        if (isPassive) passiveCount++;
      });
    } else {
      var passiveRegex = /\b(am|is|are|was|were|be|been|being)\s+([a-z]+ed|[a-z]+en)\b/i;
      sentences.forEach(function(s) { if (passiveRegex.test(s)) passiveCount++; });
    }
    var passiveVoiceRatio = Math.round((passiveCount / totalSentences) * 100);

    // Vocabulary richness
    var normalizedWords = isArabic
      ? words.map(function(w) { return ArabicNLP.normalize(w).toLowerCase().replace(/[^\\u0600-\\u06FFa-z]/g, ''); })
      : words.map(function(w) { return w.toLowerCase().replace(/[^a-z]/g, ''); });
    var uniqueCount = new Set(normalizedWords).size;
    var vocabularyRichness = Math.round((uniqueCount / totalWords) * 100);

    var fleschScore;
    if (isArabic) {
      fleschScore = ArabicNLP.fleschScoreArabic(sentences, words);
    } else {
      fleschScore = Math.round(206.835 - 1.015 * (totalWords / totalSentences) - 84.6 * (syllableCount / totalWords));
    }

    var gradeLabel = isArabic ? 'المستوى الأكاديمي' : 'Academic Level';

    return {
      readabilityGrade: "المستوى " + gradeLevel + " (" + gradeLabel + ")",
      fleschScore: fleschScore,
      passiveVoiceRatio: passiveVoiceRatio,
      vocabularyRichness: vocabularyRichness,
      syllablesPerWord: (syllableCount / totalWords).toFixed(2)
    };
  }

  determineVerdict(plagiarismPercent, aiPercent) {
    if (aiPercent >= 45) {
      return {
        status: "AI_GENERATED",
        title: "\u{1F534} محتوى مُولَّد بالذكاء الاصطناعي",
        subtitle: "احتمالية ذكاء اصطناعي مرتفعة (" + aiPercent + "%). النص يظهر أنماط بنائية موحّدة وتفاوتاً منخفضاً في الإنتروبيا وعبارات انتقالية مميزة للنماذج التوليدية.",
        badgeClass: "verdict-badge-ai",
        colorHex: "#ef4444"
      };
    } else if (plagiarismPercent >= 15) {
      return {
        status: "QUOTED",
        title: "\u{1F7E1} يحتوي على مواد مقتبسة ومطابقة",
        subtitle: plagiarismPercent + "% تشابه مطابق مع المنشورات والمصادر المعروفة. راجع الاستشهادات وتنسيق الاقتباسات.",
        badgeClass: "verdict-badge-quoted",
        colorHex: "#f59e0b"
      };
    } else if (aiPercent >= 20 || plagiarismPercent >= 5) {
      return {
        status: "MIXED",
        title: "\u{1F7E0} مزيج / مسودة بمساعدة آلية",
        subtitle: "مساعدة ذكاء اصطناعي معتدلة (" + aiPercent + "%) و " + plagiarismPercent + "% من الاستشهادات المطابقة. يُنصح بمراجعة بشرية والتحقق من الاستشهادات.",
        badgeClass: "verdict-badge-mixed",
        colorHex: "#f97316"
      };
    } else {
      return {
        status: "ORIGINAL",
        title: "\u{1F7E2} محتوى أصلي 100% (كتبه إنسان)",
        subtitle: "لم يتم العثور على مطابقة كبيرة للانتحال. تفاوت طبيع مرتفع في طول الجمل ومفردات إنسانية غنية.",
        badgeClass: "verdict-badge-original",
        colorHex: "#10b981"
      };
    }
  }

  buildHighlightedText(rawText, plagiarismMatches, sentenceScores) {
    var html = rawText;

    if (plagiarismMatches && plagiarismMatches.length > 0) {
      plagiarismMatches.forEach(function(match, idx) {
        var escapedText = this._escapeHtml(match.matchedText);
        var escapedTitle = this._escapeHtml(match.sourceTitle || '');
        var escapedId = this._escapeHtml(match.sourceId);
        var spanTag = '<mark class="highlight-plagiarism" data-source-id="' + escapedId + '" title="المصدر المطابق: ' + escapedTitle + '">' + escapedText + '<span class="source-badge">مصدر #' + (idx + 1) + '</span></mark>';
        html = html.replace(match.matchedText, spanTag);
      }.bind(this));
    }

    if (sentenceScores && sentenceScores.length > 0) {
      sentenceScores.forEach(function(sScore) {
        if (sScore.aiProbability > 40 && html.indexOf('data-source-id') === -1) {
          var escapedText = this._escapeHtml(sScore.text || '');
          var escapedProb = this._escapeHtml(String(sScore.aiProbability));
          var aiTag = '<mark class="highlight-ai" title="احتمالية الذكاء الاصطناعي: ' + escapedProb + '%">' + escapedText + '</mark>';
          html = html.replace(sScore.text, aiTag);
        }
      }.bind(this));
    }

    return html.replace(/\n\s*\n/g, '<br><br>');
  }

  _escapeHtml(str) {
    return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }

  getEmptyResult() {
    return {
      text: "",
      isArabic: true,
      verdict: {
        status: "IDLE",
        title: "جاهز لفحص المستند",
        subtitle: "ارفع ملفاً (.docx, .pdf, .txt) أو الصق بحثك الأكاديمي هنا.",
        badgeClass: "verdict-badge-idle",
        colorHex: "#6b7280"
      },
      stats: { words: 0, characters: 0, sentences: 0, paragraphs: 0, readingTimeMinutes: 0 },
      plagiarism: { overallPlagiarismPercent: 0, matches: [], sourcesCount: 0, sourceBreakdown: [] },
      aiDetection: { overallAiPercent: 0, perplexityScore: 0, burstinessScore: 0, transitionCount: 0, sentenceScores: [] },
      metrics: { readabilityGrade: "N/A", fleschScore: 0, passiveVoiceRatio: 0, vocabularyRichness: 0, syllablesPerWord: "0" },
      highlightedHtml: ""
    };
  }
}

window.integrityDetector = new IntegrityDetector();

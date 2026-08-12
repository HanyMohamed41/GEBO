/**
 * GEBO Smart Text Suite - Arabic App Controller
 */

document.addEventListener('DOMContentLoaded', async () => {
  var dropzone = document.getElementById('dropzone');
  var fileInput = document.getElementById('fileInput');
  var sampleBar = document.getElementById('sampleBar');
  var editorTextarea = document.getElementById('editorTextarea');
  var btnAnalyze = document.getElementById('btnAnalyze');
  var btnThemeToggle = document.getElementById('btnThemeToggle');
  var btnPrintReport = document.getElementById('btnPrintReport');
  var spinnerOverlay = document.getElementById('spinnerOverlay');
  var spinnerMsg = document.getElementById('spinnerMsg');
  var urlCompareInput = document.getElementById('urlCompareInput');
  var btnCompareUrl = document.getElementById('btnCompareUrl');

  var cntWords = document.getElementById('cntWords');
  var cntChars = document.getElementById('cntChars');
  var cntSentences = document.getElementById('cntSentences');
  var cntReadingTime = document.getElementById('cntReadingTime');

  var verdictBanner = document.getElementById('verdictBanner');
  var verdictIcon = document.getElementById('verdictIcon');
  var verdictTitle = document.getElementById('verdictTitle');
  var verdictSubtitle = document.getElementById('verdictSubtitle');

  var gaugePlagiarism = document.getElementById('gaugePlagiarism');
  var valPlagiarism = document.getElementById('valPlagiarism');
  var gaugeAi = document.getElementById('gaugeAi');
  var valAi = document.getElementById('valAi');

  var tabBtnReader = document.getElementById('tabBtnReader');
  var tabBtnSources = document.getElementById('tabBtnSources');
  var tabBtnMetrics = document.getElementById('tabBtnMetrics');
  var tabReader = document.getElementById('tabReader');
  var tabSources = document.getElementById('tabSources');
  var tabMetrics = document.getElementById('tabMetrics');

  var readerContainer = document.getElementById('readerContainer');
  var sourcesContainer = document.getElementById('sourcesContainer');
  var metricsContainer = document.getElementById('metricsContainer');

  var sourcesData = [];
  var samplesData = [];
  var currentAnalysis = null;
  var currentOriginalText = '';

  // Fetch JSON Data
  try {
    var responses = await Promise.all([
      fetch('data/sources.json'),
      fetch('data/samples.json')
    ]);

    if (responses[0].ok) {
      var sJson = await responses[0].json();
      sourcesData = sJson.sources || [];
      window.integrityDetector.setSources(sourcesData);
    }

    if (responses[1].ok) {
      var smpJson = await responses[1].json();
      samplesData = smpJson.samples || [];
      renderSampleChips(samplesData);
    }
  } catch (e) {
    console.warn("Data load warning:", e);
  }

  function renderSampleChips(samples) {
    sampleBar.innerHTML = '';
    samples.forEach(function(smp) {
      var chip = document.createElement('button');
      chip.className = 'sample-chip';
      chip.innerText = smp.title;
      chip.title = smp.description;
      chip.addEventListener('click', async function() {
        editorTextarea.value = smp.text;
        updateWordStats();
        await runAnalysis();
      });
      sampleBar.appendChild(chip);
    });
  }

  // File Input & Drag and Drop
  dropzone.addEventListener('click', function() { fileInput.click(); });
  fileInput.addEventListener('change', function(e) { handleFileSelect(e.target.files[0]); });

  ['dragenter', 'dragover'].forEach(function(name) {
    dropzone.addEventListener(name, function(e) { e.preventDefault(); dropzone.classList.add('dragover'); });
  });

  ['dragleave', 'drop'].forEach(function(name) {
    dropzone.addEventListener(name, function(e) { e.preventDefault(); dropzone.classList.remove('dragover'); });
  });

  dropzone.addEventListener('drop', function(e) {
    var file = e.dataTransfer.files[0];
    if (file) handleFileSelect(file);
  });

  var API_BASE = window.location.port === '8000' ? '' : 'http://localhost:8000';

  // Backend fetch helper (no authentication)
  async function fetchWithAuth(url, options) {
    options = options || {};
    return fetch(url, options);
  }

  // Check backend connection on load
  async function checkBackend() {
    try {
      var resp = await fetch(API_BASE + '/api/stats', { signal: AbortSignal.timeout(3000) });
      if (resp.ok) {
        var stats = await resp.json();
        console.log('Backend connected. Sources:', stats.total_sources, 'Snippets:', stats.total_snippets);
        return true;
      }
    } catch (e) {
      console.warn('Backend not available at', API_BASE || window.location.origin);
    }
    return false;
  }
  checkBackend();

  async function handleFileSelect(file) {
    if (!file) return;

    showSpinner('\u062C\u0627\u0631\u064D \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0627\u0644\u0646\u0635 \u0645\u0646 ' + file.name + '...');

    // Try backend upload first
    var backendError = '';
    try {
      var formData = new FormData();
      formData.append('file', file);
      var resp = await fetchWithAuth(API_BASE + '/api/upload', {
        method: 'POST',
        body: formData
      });

      if (resp.ok) {
        var data = await resp.json();
        if (data.analysis) {
          currentAnalysis = mapBackendResult(data.analysis);
        renderResults(currentAnalysis);
          hideSpinner();
          return;
        }
      } else {
        try { backendError = (await resp.json()).detail || ''; } catch (e) {}
        if (!backendError) backendError = 'HTTP ' + resp.status;
      }
    } catch (e) {
      backendError = '';
    }

    if (backendError) {
      hideSpinner();
      alert('تعذر تحليل الملف على الخادم:\n' + backendError + '\n\nسيتم الآن محاولة التحليل المحلي.');
    }

    // Fallback to client-side parsing
    try {
      var parsed = await window.fileParser.parseFile(file, function(percent) {
        spinnerMsg.innerText = '\u062C\u0627\u0631\u064D \u0627\u0644\u062A\u062D\u0644\u064A\u0644 ' + file.name + ' (' + percent + '%)...';
      });

      editorTextarea.value = parsed.text;
      updateWordStats();
      hideSpinner();
      await runAnalysis();
    } catch (err) {
      hideSpinner();
      alert('\u062E\u0637\u0623 \u0641\u064A \u0642\u0631\u0627\u0621\u0629 \u0627\u0644\u0645\u0644\u0641: ' + err.message);
    }
  }

  // Word Counters
  editorTextarea.addEventListener('input', updateWordStats);

  function updateWordStats() {
    var text = editorTextarea.value || '';
    var clean = text.trim();
    var isArabic = ArabicNLP.isArabic(clean);

    var words, sentences;
    if (isArabic) {
      words = ArabicNLP.tokenize(clean);
      sentences = ArabicNLP.splitSentences(clean);
    } else {
      words = clean ? clean.split(/\s+/) : [];
      sentences = clean ? (clean.match(/([.?!]+\s)/g) || []).length : 0;
      sentences = typeof sentences === 'number' ? sentences : (clean ? clean.split(/[.!?]+/).length - 1 : 0);
    }

    var wordCount = words.length;
    var sentenceCount = Array.isArray(sentences) ? sentences.length : sentences;

    cntWords.innerText = wordCount.toLocaleString();
    cntChars.innerText = text.length.toLocaleString();
    cntSentences.innerText = sentenceCount.toLocaleString();
    cntReadingTime.innerText = Math.max(1, Math.round(wordCount / 150)) + ' \u062F\u0642\u064A\u0642\u0629';
  }

  // Run Analysis
  btnAnalyze.addEventListener('click', async function() { await runAnalysis(); });

  // Exclusion toggle helpers
  function getExclusionOptions() {
    var el = function(id) { var e = document.getElementById(id); return e ? e.checked : true; };
    return {
      exclude_quran: el('excQuran'),
      exclude_hadith: el('excHadith'),
      exclude_poetry: el('excPoetry'),
      exclude_references: el('excRefs'),
      min_match_words: el('excShort') ? 5 : 2,
    };
  }
  function getExclusionBody() {
    return { exclusions: getExclusionOptions() };
  }

  // Book Analysis
  var btnBookAnalysis = document.getElementById('btnBookAnalysis');
  if (btnBookAnalysis) {
    btnBookAnalysis.addEventListener('click', async function() {
      var text = editorTextarea.value;
      if (!text || !text.trim()) {
        alert('\u0627\u0644\u0631\u062C\u0627\u0621 \u0625\u062F\u062E\u0627\u0644 \u0646\u0635 \u0644\u0644\u062A\u062D\u0644\u064A\u0644.');
        return;
      }
      showSpinner('\u062C\u0627\u0631\u064D \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0643\u062A\u0627\u0628...');
      try {
        var resp = await fetch(API_BASE + '/api/analyze-book', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify(Object.assign({ text: text }, getExclusionBody()))
        });
        if (resp.ok) {
          var data = await resp.json();
          var ba = data.book_analysis || {};
          var fe = ba._frontend || {};
          currentAnalysis = currentAnalysis || {};
          currentAnalysis.bookAnalysis = {
            is_long_text: true,
            total_words: ba.total_words || text.split(/\s+/).length,
            estimated_pages: ba.estimated_pages || 0,
            field: ba.field ? (ba.field.field || ba.field) : '\u063A\u064A\u0631 \u0645\u062D\u062F\u062F',
            thesis: fe.thesis || ba.thesis || {},
            structure: (ba.structure && ba.structure.chapters ? ba.structure : {chapters: ba.structure || []}),
            sections: fe.sections || ba.sections || [],
            references: ba.references || {},
            fieldObj: ba.field || bookData.field || null
          };
          renderBookAnalysis(currentAnalysis.bookAnalysis);
          // Switch to book tab
          document.getElementById('tabBtnBook').click();
        } else {
          alert('\u062A\u0639\u0630\u0631 \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0643\u062A\u0627\u0628. \u0627\u0644\u062E\u0627\u062F\u0645 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D.');
        }
      } catch (err) {
        alert('\u062E\u0637\u0623: ' + err.message);
      }
      hideSpinner();
    });
  }

  async function runAnalysis() {
    var text = editorTextarea.value;
    if (!text || !text.trim()) {
      alert("\u0627\u0644\u0631\u062C\u0627\u0621 \u062A\u0631\u0642\u064A\u0645 \u0627\u0644\u0646\u0635 \u0623\u0648 \u0627\u0644\u0644\u0635\u0642 \u0628\u0647 \u0644\u0644\u062A\u062D\u0644\u064A\u0644.");
      return;
    }

    showSpinner("\u062C\u0627\u0631\u064D \u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u062A\u062D\u0644\u064A\u0644...");

    // Try combined backend: DB + web search in one call
    var usedBackend = false;
    try {
      spinnerMsg.innerText = "\u062C\u0627\u0631\u064D \u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u0646\u0635 \u0648\u0627\u0644\u0628\u062D\u062B \u0641\u064A \u0627\u0644\u0648\u064A\u0628... \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u0633\u062A\u063A\u0631\u0642 \u0628\u0639\u0636 \u0627\u0644\u0646\u062A\u0627\u0626\u062C.";
      var compareUrl = urlCompareInput.value.trim() || '';
      var resp = await fetch(API_BASE + '/api/analyze-full', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(Object.assign({ text: text, url: compareUrl }, getExclusionBody())),
        signal: AbortSignal.timeout(150000)
      });
      if (resp.ok) {
        var data = await resp.json();
        if (data && data.verdict) {
          currentAnalysis = mapBackendResult(data);
          usedBackend = true;
        }
      }
    } catch (err) {
      console.warn('Combined analyze failed, trying DB-only:', err.message || err);
    }

    // Fallback: DB-only analyze
    if (!usedBackend) {
      try {
        spinnerMsg.innerText = "\u062C\u0627\u0631\u064D \u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u062A\u062D\u0644\u064A\u0644...";
var resp2 = await fetch(API_BASE + '/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(Object.assign({ text: text }, getExclusionBody()))
      });
        if (resp2.ok) {
          var data2 = await resp2.json();
          if (data2 && data2.verdict) {
            currentAnalysis = mapBackendResult(data2);
            usedBackend = true;
          }
        }
      } catch (err2) {
        console.warn('Backend unavailable, using client-side detection');
      }
    }

    renderResults(currentAnalysis);
    hideSpinner();
  }

  function mapBackendResult(data) {
    var plag = data.plagiarism || {};
    var ai = data.ai_detection || {};
    var verdict = data.verdict || {};
    var nlpData = data.nlp_analysis || {};
    var writingQuality = verdict.writing_quality || '-';
    var riskLevel = verdict.risk_level || 'unknown';
    var recommendations = verdict.recommendations || [];

    var sources = (plag.matches || []).map(function(m) {
      return {
        title: m.title || '\u0645\u0635\u062F\u0631',
        authors: m.authors || '',
        year: m.year || '',
        journal: m.journal || '',
        url: m.url || '',
        sourceType: m.source_type || '',
        similarityPercent: m.similarity_percent || 0,
        matchedSnippets: (m.snippet_matches || []).map(function(s) {
          return { snippetText: s.text || '' };
        }),
        apaCitation: (m.authors || '') + ' (' + (m.year || '') + '). ' + (m.title || '') + '. ' + (m.journal || ''),
        mlaCitation: (m.authors || '') + '. "' + (m.title || '') + '." ' + (m.year || '')
      };
    });

    var webMatches = (plag.web_matches || []).map(function(m) {
      return {
        url: m.url || '',
        matched_text: m.matched_text || '',
        source_snippet: m.source_snippet || '',
        matched_words: m.matched_words || 0,
        match_type: m.match_type || 'unknown',
        similarity: m.similarity || 0,
        source_engine: m.source_engine || 'Unknown',
        page_title: m.page_title || ''
      };
    });

    var burstScore = ai.burstiness || 0;
    var transitionCount = ai.transition_count || 0;
    var ttr = ai.ttr ? (ai.ttr * 100).toFixed(1) : '0';
    var reasons = ai.reasons || [];
    var evidence = ai.evidence || [];
    var confidence = ai.confidence || 0;
    var entropy = ai.entropy || {};
    var rhythm = ai.rhythm || {};
    var vocabDiversity = ai.vocabulary_diversity || {};

    // Recalculate plagiarism percentage to include web matches (weighted by match type)
    var dbPercent = plag.overall_percent || 0;
    var webPercent = 0;
    if (webMatches.length > 0) {
      var originalText = nlpData.original_text || '';
      var inputWords = originalText.split(/\s+/).filter(function(w) { return w.length > 0; });
      var weightedMatches = 0;
      webMatches.forEach(function(m) {
        var matchWords = (m.matched_text || '').split(/\s+/);
        var matchType = m.match_type || 'unknown';
        if (matchType === 'exact') weightedMatches += matchWords.length;
        else if (matchType === 'near_exact') weightedMatches += Math.round(matchWords.length * 0.85);
        else if (matchType === 'paraphrased') weightedMatches += Math.round(matchWords.length * 0.65);
        else weightedMatches += Math.round(matchWords.length * 0.45);
      });
      var totalWords = inputWords.length || 1;
      webPercent = Math.min(100, Math.round((weightedMatches / totalWords) * 100));
    }

    var bookData = data.book_analysis || null;

    return {
      verdict: {
        status: verdict.status || 'ORIGINAL',
        title: verdict.title || '\u0645\u062D\u062A\u0648\u0649 \u0623\u0635\u0644\u064A\u0627',
        subtitle: verdict.subtitle || '',
        badgeClass: verdict.status === 'ORIGINAL' ? 'badge-ok' : verdict.status === 'AI_GENERATED' ? 'badge-danger' : 'badge-warning',
        writingQuality: writingQuality,
        riskLevel: riskLevel,
        recommendations: recommendations
      },
      plagiarism: {
        overallPlagiarismPercent: Math.max(dbPercent, webPercent),
        sourceBreakdown: sources,
        web_matches: webMatches
      },
      aiDetection: {
        overallAiPercent: ai.overall_percent || 0,
        burstinessScore: burstScore,
        transitionCount: transitionCount,
        ttrPercent: ttr,
        confidence: confidence,
        reasons: reasons,
        evidence: evidence,
        entropy: entropy,
        rhythm: rhythm,
        vocabularyDiversity: vocabDiversity
      },
      highlightedHtml: '',
      metrics: {
        readabilityGrade: '-',
        vocabularyRichness: ttr,
        passiveVoiceRatio: '-',
        entropy: entropy.char_entropy || '-',
        wordEntropy: entropy.word_entropy || '-',
        rhythmVariety: rhythm.rhythm_variety || '-',
        vocabDiversity: vocabDiversity.hapax_ratio || '-',
        avgWordLength: ai.stylometry ? ai.stylometry.avg_word_length : '-',
        wordLengthStd: ai.stylometry ? ai.stylometry.word_length_std : '-'
      },
      bookAnalysis: bookData,
      exclusions: data.exclusions || null
    };
  }

  function renderResults(res) {
    verdictBanner.className = 'verdict-banner ' + res.verdict.badgeClass;
    var icons = { ORIGINAL: '\u{1F7E2}', QUOTED: '\u{1F7E1}', AI_GENERATED: '\u{1F534}' };
    verdictIcon.innerText = icons[res.verdict.status] || '\u{1F7E0}';
    verdictTitle.innerText = res.verdict.title;
    verdictSubtitle.innerText = res.verdict.subtitle;

    setGaugeValue(gaugePlagiarism, valPlagiarism, res.plagiarism.overallPlagiarismPercent);
    setGaugeValue(gaugeAi, valAi, res.aiDetection.overallAiPercent);

    readerContainer.innerHTML = res.highlightedHtml || '<p style="color: var(--text-dim);">\u0644\u0645 \u064A\u062A\u0645 \u062A\u0645\u064A\u064A\u0632 \u062A\u0645\u064A\u064A\u0632\u0627\u062A.</p>';

    renderSourcesList(res.plagiarism.sourceBreakdown, res.plagiarism.web_matches);
    renderMetricsTab(res.metrics, res.aiDetection);
    renderEvidence(res.aiDetection);
    renderVerdictDetails(res.verdict);

    renderBookAnalysis(res.bookAnalysis);
  }

  function renderVerdictDetails(verdict) {
    var container = document.getElementById('verdictDetails');
    if (!container) return;
    var html = '';
    if (verdict.riskLevel) {
      var riskColors = { low: '#10b981', medium: '#f59e0b', high: '#ef4444', critical: '#dc2626' };
      var riskLabels = { low: '\u0645\u0646\u062E\u0641\u0636', medium: '\u0645\u062A\u0648\u0633\u0637', high: '\u0645\u0631\u062A\u0641\u0639', critical: '\u062D\u0631\u062C' };
      var color = riskColors[verdict.riskLevel] || '#6b7280';
      html += '<div class="verdict-detail-row"><span class="verdict-detail-label">\u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u062E\u0637\u0648\u0631\u0629</span><span class="verdict-detail-value" style="color:' + color + ';font-weight:600;">' + (riskLabels[verdict.riskLevel] || verdict.riskLevel) + '</span></div>';
    }
    if (verdict.writingQuality) {
      html += '<div class="verdict-detail-row"><span class="verdict-detail-label">\u062C\u0648\u062F\u0629 \u0627\u0644\u0643\u062A\u0627\u0628\u0629</span><span class="verdict-detail-value">' + verdict.writingQuality + '/100</span></div>';
    }
    if (verdict.recommendations && verdict.recommendations.length > 0) {
      html += '<div class="verdict-detail-row" style="flex-direction:column;align-items:flex-start;"><span class="verdict-detail-label">\u062A\u0648\u0635\u064A\u0627\u062A</span><ul style="margin:4px 0 0 0;padding:0;list-style:none;">';
      verdict.recommendations.forEach(function(r) {
        html += '<li style="font-size:12px;color:var(--text-secondary);padding:2px 0;">\u2022 ' + escapeHtml(r) + '</li>';
      });
      html += '</ul></div>';
    }
    // Exclusion stats
    var exc = currentAnalysis && currentAnalysis.exclusions;
    if (exc && exc.applied && exc.stats) {
      var s = exc.stats;
      html += '<div class="verdict-detail-row" style="flex-wrap:wrap;gap:4px;"><span class="verdict-detail-label">\u0627\u0633\u062A\u062B\u0646\u0627\u0621\u0627\u062A \u0630\u0643\u064A\u0629</span>';
      html += '<span class="verdict-detail-value" style="font-size:12px;color:#818cf8;">\u0627\u0633\u062A\u0628\u0639\u062F ' + s.excluded_words + ' \u0643\u0644\u0645\u0629 (' + s.excluded_percent + '%)</span>';
      html += '</div>';
      if (s.by_type) {
        var typeLabels = { quran: '\u0622\u064A\u0627\u062A', hadith: '\u0623\u062D\u0627\u062F\u064A\u062B', poetry: '\u0623\u0634\u0639\u0627\u0631', references: '\u0645\u0631\u0627\u062C\u0639', citation: '\u0627\u0633\u062A\u0634\u0647\u0627\u062F\u0627\u062A', mixed: '\u0645\u062A\u0639\u062F\u062F' };
        html += '<div class="verdict-detail-row" style="flex-wrap:wrap;gap:4px 12px;font-size:11px;color:var(--text-muted);">';
        for (var t in s.by_type) {
          if (s.by_type.hasOwnProperty(t)) {
            var lbl = typeLabels[t] || t;
            html += '<span>\u2022 ' + lbl + ': ' + s.by_type[t].words + ' \u0643\u0644\u0645\u0629</span>';
          }
        }
        html += '</div>';
      }
    }
    container.innerHTML = html;
    container.style.display = html ? 'flex' : 'none';
  }

  function renderEvidence(aiStats) {
    var container = document.getElementById('evidenceContainer');
    if (!container) return;
    if (!aiStats.evidence || aiStats.evidence.length === 0) {
      container.style.display = 'none';
      return;
    }
    container.style.display = 'block';
    var html = '<div style="display:flex;flex-direction:column;gap:8px;">';
    aiStats.evidence.forEach(function(ev) {
      var severityColors = {
        'high': '#ef4444',
        'medium': '#f59e0b',
        'low': '#3b82f6',
        'negative': '#10b981'
      };
      var color = severityColors[ev.severity] || '#6b7280';
      html += '<div class="evidence-item" style="border-' + (document.dir === 'rtl' ? 'right' : 'left') + ': 3px solid ' + color + ';">' +
        '<div class="evidence-header">' +
        '<span class="evidence-label" style="color:' + color + ';">' + escapeHtml(ev.label || ev.indicator || '') + '</span>' +
        '<span class="evidence-severity" style="background:' + color + '22;color:' + color + ';border:1px solid ' + color + '44;">' + escapeHtml(ev.severity || '') + '</span>' +
        '</div>' +
        '<div class="evidence-detail">' + escapeHtml(ev.detail || '') + '</div>';
      if (ev.examples && ev.examples.length > 0) {
        html += '<div class="evidence-examples"><span style="font-size:11px;color:var(--text-muted);">' + '\u0623\u0645\u062B\u0644\u0629' + ':</span> ';
        ev.examples.forEach(function(ex) {
          html += '<code style="font-size:11px;background:var(--bg-subtle);padding:1px 6px;border-radius:4px;margin:1px 2px;display:inline-block;">' + escapeHtml(ex) + '</code>';
        });
        html += '</div>';
      }
      html += '</div>';
    });
    html += '</div>';
    container.innerHTML = html;
  }

  function setGaugeValue(gaugeEl, valEl, percent) {
    valEl.innerText = percent + '%';
    gaugeEl.style.setProperty('--percentage', percent);
    gaugeEl.style.setProperty('--gauge-color', percent > 50 ? '#ef4444' : percent > 20 ? '#f59e0b' : '#10b981');
  }

  function renderSourcesList(sources, webMatches) {
    if (!sources || sources.length === 0) {
      sourcesContainer.innerHTML =
        '<div style="text-align: center; padding: 30px; color: var(--text-muted);">' +
        '<div style="font-size: 32px; margin-bottom: 8px;">&#10003;</div>' +
        '<p>\u0644\u0645 \u064A\u062A\u0645 \u0627\u0643\u062A\u0634\u0627\u0641 \u0645\u0635\u0627\u062F\u0631 \u0645\u0646\u062A\u0642\u0644\u0629 \u0641\u064A \u0642\u0627\u0639\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A.</p></div>';
    } else {
      var html = '';
      sources.forEach(function(src, idx) {
        var snippetList = '';
        if (src.matchedSnippets) {
          src.matchedSnippets.forEach(function(s) {
            snippetList += '<div class="snippet-box">\u00AB' + escapeHtml(s.snippetText) + '\u00BB</div>';
          });
        }

        var mainSnippet = (src.matchedSnippets && src.matchedSnippets.length > 0) ? src.matchedSnippets[0].snippetText : '';
        var sbsId = 'sideBySide_' + idx;
        var sbsKey = 'sbsOpen_' + idx;
        var safeSourceUrl = safeUrl(src.url);
        var isDemo = src.sourceType === 'demo' || !src.url;
        var titleEl = (!isDemo && safeSourceUrl && safeSourceUrl !== '#')
          ? '<a href="' + safeSourceUrl + '" target="_blank" rel="noopener noreferrer" class="source-title">\u0645\u0635\u062F\u0631 #' + (idx + 1) + ': ' + escapeHtml(src.title) + '</a>'
          : '<div class="source-title">\u0645\u0635\u062F\u0631 #' + (idx + 1) + ': ' + escapeHtml(src.title) + '</div>';
        var demoBadge = isDemo
          ? '<span class="demo-badge" title="\u0628\u064A\u0627\u0646\u0627\u062A \u062A\u062C\u0631\u064A\u0628\u064A\u0629 \u0644\u0644\u0639\u0631\u0636 \u0641\u0642\u0637 \u2014 \u0623\u0636\u0641 \u0645\u0635\u0627\u062F\u0631 \u062D\u0642\u064A\u0642\u064A\u0629 \u0644\u0644\u0643\u0634\u0641 \u0639\u0646 \u0627\u0644\u0627\u0646\u062A\u062D\u0627\u0644 \u0627\u0644\u062D\u0642\u064A\u0642\u064A">\u0628\u064A\u0627\u0646\u0627\u062A \u062A\u062C\u0631\u064A\u0628\u064A\u0629</span>'
          : '';
        html +=
          '<div class="source-card">' +
          '<div class="source-card-header"><div>' +
          titleEl +
          '<div class="source-meta">\u0627\u0644\u0645\u0624\u0644\u0641\u0648\u0646: ' + escapeHtml(src.authors) + ' (' + escapeHtml(src.year) + ') &bull; ' + escapeHtml(src.journal || '') + '</div>' +
          '</div><div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">' +
          (isDemo ? demoBadge : '') +
          '<span class="source-percent">' + escapeHtml(src.similarityPercent) + '% \u0645\u0637\u0627\u0628\u0642\u0629</span></div></div>' +
          snippetList +
          '<div class="citation-actions">' +
          '<button class="btn-copy-cite" onclick="copyCitation(' + eventArg(src.apaCitation) + ')">\u0646\u0633\u062E\u0629 APA</button>' +
          '<button class="btn-copy-cite" onclick="copyCitation(' + eventArg(src.mlaCitation) + ')">\u0646\u0633\u062E\u0629 MLA</button>' +
          (mainSnippet ? '<button class="btn-copy-cite btn-side-by-side" onclick="toggleSideBySide(' + idx + ',' + eventArg(mainSnippet) + ')">\u2194 \u0645\u0642\u0627\u0631\u0646\u0629</button>' : '') +
          '</div>' +
          '<div id="' + sbsId + '" class="side-by-side-panel" style="display:none;">' +
          '<div class="side-by-side-col"><div class="side-by-side-label">\u0646\u0635\u0643</div><div class="side-by-side-text" id="sbsOriginal_' + idx + '">\u062C\u0627\u0631\u064D \u0627\u0644\u0628\u062D\u062B \u0639\u0646 \u0627\u0644\u0646\u0635 \u0627\u0644\u0645\u0637\u0627\u0628\u0642...</div></div>' +
          '<div class="side-by-side-col"><div class="side-by-side-label">\u0627\u0644\u0645\u0635\u062F\u0631</div><div class="side-by-side-text source-highlight">' + highlightOverlap(mainSnippet, mainSnippet) + '</div></div>' +
          '</div>' +
          '</div>';
      });

      sourcesContainer.innerHTML = html;
    }

    // Render web matches
    if (webMatches && webMatches.length > 0) {
      var webHtml = '<div style="margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border-color);">' +
        '<h3 style="font-size: 14px; margin-bottom: 12px; color: var(--text-primary);">\u0645\u0635\u0627\u062F\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0627\u0644\u0648\u064A\u0628 (' + webMatches.length + '):</h3>';

      webMatches.forEach(function(match) {
        var matchTypeLabels = {
          'exact': '\u0645\u0637\u0627\u0628\u0642\u0629 \u062F\u0642\u064A\u0642\u064A\u0629',
          'near_exact': '\u0645\u0637\u0627\u0628\u0642\u0629 \u0643\u0627\u0633\u0629',
          'paraphrased': '\u0645\u0639\u0627\u0631\u0636\u0629 \u0628\u0639\u0646\u0627\u0635\u0631',
          'thematic': '\u0645\u0634\u062A\u0631\u063A\u0629 \u0645\u0639\u0646\u0627\u0648\u064A\u0629'
        };
        var matchTypeColors = {
          'exact': '#ef4444',
          'near_exact': '#f59e0b',
          'paraphrased': '#3b82f6',
          'thematic': '#6b7280'
        };
        var typeLabel = matchTypeLabels[match.match_type] || match.match_type;
        var typeColor = matchTypeColors[match.match_type] || '#6b7280';
        var engineBadge = match.source_engine || 'Web';
        var simScore = match.similarity ? match.similarity + '%' : '';
        var matchUrl = safeUrl(match.url);
        var matchTitle = escapeHtml(match.page_title || match.url || '');

        webHtml += '<div class="source-card" style="border-right: 3px solid ' + typeColor + ';">' +
          '<div class="source-card-header"><div>' +
          '<a href="' + matchUrl + '" target="_blank" rel="noopener noreferrer" class="source-title">' + matchTitle + '</a>' +
          '<div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap;">' +
          '<span style="font-size:11px;padding:2px 8px;border-radius:10px;background:' + typeColor + '22;color:' + typeColor + ';border:1px solid ' + typeColor + '44;">' + escapeHtml(typeLabel) + (simScore ? ' ' + simScore : '') + '</span>' +
          '<span style="font-size:11px;padding:2px 8px;border-radius:10px;background:#10b98122;color:#10b981;border:1px solid #10b98144;">' + escapeHtml(engineBadge) + '</span>' +
          '</div></div></div>' +
          '<div class="snippet-box">\u00AB' + escapeHtml(match.matched_text) + '\u00BB</div>' +
          (match.source_snippet ? '<div class="snippet-box" style="background:#1e293b;border-left:3px solid ' + typeColor + ';margin-top:4px;font-style:italic;">\u2190 ' + escapeHtml(match.source_snippet) + '</div>' : '') +
          '<div style="font-size:11px;color:var(--text-secondary);margin-top:4px;word-break:break-all;">' + escapeHtml(match.url) + '</div>' +
          '</div>';
      });

      webHtml += '</div>';
      sourcesContainer.innerHTML += webHtml;
    }
  }

  function renderMetricsTab(metrics, aiStats) {
    var confidenceBar = aiStats.confidence ? '<div class="metric-row"><span class="metric-label">\u062B\u0642\u0629 \u0627\u0644\u062A\u0646\u0628\u0624</span><span class="metric-val">' + (aiStats.confidence * 100).toFixed(0) + '%</span></div>' : '';
    var entropyRow = metrics.entropy !== '-' ? '<div class="metric-row"><span class="metric-label">\u0627\u0644\u0625\u0646\u062A\u0631\u0648\u0628\u064A\u0627 \u0627\u0644\u062D\u0631\u0641\u064A\u0629</span><span class="metric-val">' + metrics.entropy + ' \u0628\u062A</span></div>' : '';
    var wordEntropyRow = metrics.wordEntropy !== '-' ? '<div class="metric-row"><span class="metric-label">\u0627\u0644\u0625\u0646\u062A\u0631\u0648\u0628\u064A\u0627 \u0627\u0644\u0643\u0644\u0645\u064A\u0629</span><span class="metric-val">' + metrics.wordEntropy + ' \u0628\u062A</span></div>' : '';
    var rhythmRow = metrics.rhythmVariety !== '-' ? '<div class="metric-row"><span class="metric-label">\u062A\u0646\u0648\u0639 \u0625\u064A\u0642\u0627\u0639 \u0627\u0644\u062C\u0645\u0644</span><span class="metric-val">' + metrics.rhythmVariety + '</span></div>' : '';
    var hapaxRow = metrics.vocabDiversity !== '-' ? '<div class="metric-row"><span class="metric-label">\u0646\u0633\u0628\u0629 \u0627\u0644\u0643\u0644\u0645\u0627\u062A \u0627\u0644\u0641\u0631\u064A\u062F\u0629 (Hapax)</span><span class="metric-val">' + (metrics.vocabDiversity * 100).toFixed(1) + '%</span></div>' : '';
    var wordLenRow = metrics.avgWordLength !== '-' ? '<div class="metric-row"><span class="metric-label">\u0645\u062A\u0648\u0633\u0637 \u0637\u0648\u0644 \u0627\u0644\u0643\u0644\u0645\u0629</span><span class="metric-val">' + metrics.avgWordLength + ' \u062D\u0631\u0641</span></div>' : '';

    metricsContainer.innerHTML =
      '<div class="metric-section">' +
      '<div class="metric-row"><span class="metric-label">\u062F\u0631\u062C\u0629 \u0633\u0647\u0648\u0644\u0629 \u0627\u0644\u0642\u0631\u0627\u0621\u0629</span><span class="metric-val">' + metrics.readabilityGrade + '</span></div>' +
      '<div class="metric-row"><span class="metric-label">\u062A\u0646\u0648\u0639 \u0627\u0644\u0645\u0641\u0631\u062F\u0627\u062A (TTR)</span><span class="metric-val">' + metrics.vocabularyRichness + '% \u0643\u0644\u0645\u0627\u062A \u0641\u0631\u064A\u062F\u0629</span></div>' +
      '<div class="metric-row"><span class="metric-label">\u0627\u0644\u062A\u0634\u062A\u062A \u0641\u064A \u0637\u0648\u0644 \u0627\u0644\u062C\u0645\u0644</span><span class="metric-val">' + aiStats.burstinessScore + '/100</span></div>' +
      '<div class="metric-row"><span class="metric-label">\u0639\u062F\u062F \u0627\u0644\u0639\u0628\u0627\u0631\u0627\u062A \u0627\u0644\u0627\u0646\u062A\u0642\u0627\u0644\u064A\u0629</span><span class="metric-val">' + aiStats.transitionCount + ' \u0645\u0631\u062A\u0628</span></div>' +
      confidenceBar +
      '</div>' +
      '<div class="metric-section" style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border-color);">' +
      '<h4 style="font-size:13px;margin-bottom:8px;color:var(--text-secondary);">\u0627\u0644\u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0623\u0633\u0644\u0648\u0628\u064A</h4>' +
      entropyRow + wordEntropyRow + rhythmRow + hapaxRow + wordLenRow +
      '</div>';
  }

  function renderBookAnalysis(bookData) {
    var tabBtn = document.getElementById('tabBtnBook');
    var container = document.getElementById('bookContainer');
    if (!container) return;
    if (!bookData || !bookData.is_long_text) {
      tabBtn.style.display = 'none';
      return;
    }
    tabBtn.style.display = 'inline-flex';

    var fieldLabel = bookData.field || '';
    if (bookData.fieldObj && typeof bookData.fieldObj === 'object' && bookData.fieldObj.field) {
      fieldLabel = bookData.fieldObj.field;
    } else if (typeof bookData.field === 'object' && bookData.field && bookData.field.field) {
      fieldLabel = bookData.field.field;
    }
    var fieldLabels = {
      fiqh: '\u0641\u0642\u0647', hadith: '\u062D\u062F\u064A\u062B', tafsir: '\u062A\u0641\u0633\u064A\u0631',
      linguistics: '\u0644\u063A\u0629', history: '\u062A\u0627\u0631\u064A\u062E', philosophy: '\u0641\u0644\u0633\u0641\u0629',
      sufism: '\u062A\u0635\u0648\u0641', poetry: '\u0634\u0639\u0631', literature: '\u0623\u062F\u0628',
      science: '\u0639\u0644\u0645', medicine: '\u0637\u0628', general: '\u0639\u0627\u0645',
      usul: '\u0623\u0635\u0648\u0644', shia: '\u0634\u064A\u0639\u0629', biography: '\u062A\u0631\u0627\u062C\u0645',
      bibliography: '\u0628\u0628\u0644\u064A\u0648\u063A\u0631\u0627\u0641\u064A\u0627', geography: '\u062C\u063A\u0631\u0627\u0641\u064A\u0627'
    };
    fieldLabel = fieldLabels[fieldLabel] || fieldLabel;

    var html = '';

    // Thesis info
    if (bookData.thesis && bookData.thesis.is_thesis) {
      var thesis = bookData.thesis;
      var degreeLabels = { master: '\u0645\u0627\u062C\u0633\u062A\u064A\u0631', phd: '\u062F\u0643\u062A\u0648\u0631\u0627\u0647', supplementary: '\u062A\u0643\u0645\u064A\u0644\u064A', thesis: '\u0631\u0633\u0627\u0644\u0629 \u0639\u0644\u0645\u064A\u0629' };
      html += '<div class="book-thesis-badge">' +
        '<span class="book-thesis-icon">\u{1F393}</span>' +
        '<span class="book-thesis-text">' + (degreeLabels[thesis.degree] || '\u0631\u0633\u0627\u0644\u0629 \u0639\u0644\u0645\u064A\u0629') + '</span>' +
        (thesis.university ? '<span class="book-thesis-meta">' + escapeHtml(thesis.university) + '</span>' : '') +
        (thesis.supervisor ? '<span class="book-thesis-meta">' + '\u0625\u0634\u0631\u0627\u0641: ' + escapeHtml(thesis.supervisor) + '</span>' : '') +
        (thesis.year ? '<span class="book-thesis-meta">' + thesis.year + '</span>' : '') +
        '</div>';
      if (thesis.college) {
        html += '<div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;padding:0 4px;">' + escapeHtml(thesis.college) + (thesis.department ? ' - ' + escapeHtml(thesis.department) : '') + '</div>';
      }
    }

    // Header summary
    html += '<div class="book-summary">';
    html += '<div class="book-summary-row"><span class="book-summary-label">\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0643\u0644\u0645\u0627\u062A</span><span class="book-summary-val">' + (bookData.total_words || 0).toLocaleString() + '</span></div>';
    html += '<div class="book-summary-row"><span class="book-summary-label">\u0627\u0644\u0635\u0641\u062D\u0627\u062A \u0627\u0644\u062A\u0642\u0631\u064A\u0631\u064A\u0629</span><span class="book-summary-val">~' + (bookData.estimated_pages || 0) + '</span></div>';
    html += '<div class="book-summary-row"><span class="book-summary-label">\u0627\u0644\u0645\u062C\u0627\u0644 \u0627\u0644\u0639\u0644\u0645\u064A</span><span class="book-summary-val">' + (fieldLabel || '\u063A\u064A\u0631 \u0645\u062D\u062F\u062F') + '</span></div>';
    html += '</div>';

    // Structure sections
    var structItems = [];
    if (bookData.structure) {
      if (Array.isArray(bookData.structure)) {
        structItems = bookData.structure;
      } else if (bookData.structure.chapters && Array.isArray(bookData.structure.chapters)) {
        structItems = bookData.structure.chapters.map(function(c) { return {type:'chapter', title:c.title || c.text || ''}; });
      }
    }
    if (structItems.length > 0) {
      html += '<h4 style="font-size:14px;margin:16px 0 8px;color:var(--text-secondary);">\u00AB \u0647\u064A\u0643\u0644 \u0627\u0644\u0643\u062A\u0627\u0628 \u00BB</h4>';
      html += '<div class="book-structure">';
      structItems.forEach(function(sec) {
        var typeIcons = { chapter: '\u{1F4D6}', section: '\u{1F4C4}', subsection: '\u{1F4CB}' };
        var icon = typeIcons[sec.type] || '\u{1F4DD}';
        html += '<div class="book-structure-item">' +
          '<span class="book-structure-icon">' + icon + '</span>' +
          '<span class="book-structure-title">' + escapeHtml(sec.title || sec.text || '') + '</span>' +
          '<span class="book-structure-meta">' + (sec.word_count || 0).toLocaleString() + ' \u0643\u0644\u0645\u0629</span>' +
          '</div>';
      });
      html += '</div>';
    }

    // Sections breakdown
    if (bookData.sections && bookData.sections.length > 0) {
      html += '<h4 style="font-size:14px;margin:16px 0 8px;color:var(--text-secondary);">\u062A\u0641\u0635\u064A\u0644 \u0627\u0644\u0641\u0635\u0648\u0644</h4>';
      html += '<div class="book-sections">';
      bookData.sections.forEach(function(sec) {
        html += '<div class="book-section-card">' +
          '<div class="book-section-header">' +
          '<span class="book-section-num">\u00A7 ' + (sec.index || sec.section_index || 0) + '</span>' +
          '<span class="book-section-title">' + escapeHtml(sec.title || sec.heading || '\u0642\u0633\u0645') + '</span>' +
          '<span class="book-section-words">' + (sec.word_count || 0).toLocaleString() + ' \u0643\u0644\u0645\u0629</span>' +
          '</div>';
        if (sec.ai_score !== undefined) {
          var aiColor = sec.ai_score > 40 ? '#ef4444' : sec.ai_score > 15 ? '#f59e0b' : '#10b981';
          html += '<div class="book-section-metrics">' +
            '<span style="color:' + aiColor + ';">AI: ' + sec.ai_score + '%</span>';
          if (sec.plagiarism_score !== undefined) {
            var plagColor = sec.plagiarism_score > 15 ? '#ef4444' : sec.plagiarism_score > 5 ? '#f59e0b' : '#10b981';
            html += '<span style="color:' + plagColor + ';">\u0627\u0646\u062A\u062D\u0627\u0644: ' + sec.plagiarism_score + '%</span>';
          }
          html += '</div>';
        }
        html += '</div>';
      });
      html += '</div>';
    }

    // References
    if (bookData.references) {
      html += '<h4 style="font-size:14px;margin:16px 0 8px;color:var(--text-secondary);">\u0627\u0644\u0645\u0631\u0627\u062C\u0639</h4>';
      html += '<div class="book-references">';
      html += '<div class="book-ref-row"><span>\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0645\u0631\u0627\u062C\u0639</span><span>' + (bookData.references.total || 0) + '</span></div>';
      html += '<div class="book-ref-row"><span>\u0635\u062D\u064A\u062D\u0629</span><span style="color:#10b981;">' + (bookData.references.valid || 0) + '</span></div>';
      html += '<div class="book-ref-row"><span>\u0645\u0634\u0628\u0648\u0647\u0629</span><span style="color:#ef4444;">' + (bookData.references.suspicious || 0) + '</span></div>';
      if (bookData.references.issues && bookData.references.issues.length > 0) {
        html += '<div style="margin-top:8px;"><span style="font-size:12px;color:var(--text-muted);">\u0645\u0634\u0627\u0643\u0644:</span><ul style="margin:4px 0 0;padding:0 16px;font-size:12px;color:var(--text-secondary);">';
        bookData.references.issues.forEach(function(issue) {
          html += '<li style="padding:1px 0;">' + issue + '</li>';
        });
        html += '</ul></div>';
      }
      html += '</div>';
    }

    container.innerHTML = html;
  }

  // URL Comparison
  btnCompareUrl.addEventListener('click', async function() {
    var url = urlCompareInput.value.trim();
    if (!url) {
      alert('\u0623\u062F\u062E\u0644 \u0631\u0627\u0628\u0637 \u0648\u064A\u0628 \u0644\u0644\u0645\u0642\u0627\u0631\u0646\u0629.');
      return;
    }

    showSpinner('\u062C\u0627\u0631\u064D \u062C\u0644\u0628 \u0645\u062D\u062A\u0648\u0649 \u0627\u0644\u0635\u0641\u062D\u0629...');

    try {
      var resp = await fetchWithAuth(API_BASE + '/api/compare-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          url: url,
          text: editorTextarea.value || ''
        })
      });

      if (!resp.ok) throw new Error('Server error');

      var data = await resp.json();
      renderUrlComparison(data);
    } catch (err) {
      alert('\u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u062A\u0642\u064A\u064A\u0646: ' + err.message);
    }

    hideSpinner();
  });

  function renderUrlComparison(data) {
    var sourcesHtml = '<div class="source-card" style="border-right: 4px solid #3b82f6;">' +
      '<div class="source-card-header"><div>' +
      '<div class="source-title">\u0645\u0642\u0627\u0631\u0646\u0629 \u0645\u0639: ' + (data.url_title || data.url) + '</div>' +
      '<div class="source-meta">' + data.url + '</div>' +
      '</div><span class="source-percent" style="color: ' + (data.plagiarism_percent > 20 ? '#ef4444' : '#10b981') + ';">' + data.plagiarism_percent + '% \u0645\u0637\u0627\u0628\u0642\u0629</span></div>';

    if (data.matches && data.matches.length > 0) {
      data.matches.forEach(function(m) {
        sourcesHtml += '<div class="snippet-box">\u00AB' + m.matched_text + '\u00BB <span style="color: var(--text-dim); font-size: 12px;">(' + (m.match_type === 'exact' ? '\u0645\u0637\u0627\u0628\u0642\u0629 \u062F\u0642\u064A\u0642\u064A\u0629' : '\u0645\u0639\u0627\u062F\u0629 \u062A\u0634\u0628\u064A\u0647') + ')</span></div>';
      });
    } else {
      sourcesHtml += '<div style="padding: 12px; color: var(--text-dim);">\u0644\u0645 \u064A\u062A\u0645 \u0627\u0643\u062A\u0634\u0627\u0641 \u062A\u0637\u0627\u0628\u0642 \u0645\u0639 \u0645\u062D\u062A\u0648\u0649 \u0627\u0644\u0635\u0641\u062D\u0629.</div>';
    }

    sourcesHtml += '</div>';

    sourcesContainer.innerHTML = sourcesHtml + sourcesContainer.innerHTML;

    // Update gauge
    setGaugeValue(gaugePlagiarism, valPlagiarism, data.plagiarism_percent);
  }

  var tabBtnBook = document.getElementById('tabBtnBook');
  var tabBook = document.getElementById('tabBook');

  // Tabs
  var tabs = [
    { btn: tabBtnReader, content: tabReader },
    { btn: tabBtnSources, content: tabSources },
    { btn: tabBtnMetrics, content: tabMetrics },
    { btn: tabBtnBook, content: tabBook }
  ];

  tabs.forEach(function(t) {
    t.btn.addEventListener('click', function() {
      tabs.forEach(function(x) {
        x.btn.classList.remove('active');
        x.content.classList.remove('active');
      });
      t.btn.classList.add('active');
      t.content.classList.add('active');
    });
  });

  // View Mode
  var btnViewMode = document.getElementById('btnViewMode');
  if (btnViewMode) {
    function applyCompactView(enable) {
      if (enable) {
        document.body.classList.add('compact-view');
        btnViewMode.innerHTML = '\u0639\u0631\u0636 \u0642\u064A\u0627\u0633\u064A';
      } else {
        document.body.classList.remove('compact-view');
        btnViewMode.innerHTML = '\u0645\u0644\u0627\u0626\u0645 \u0644\u0644\u0634\u0627\u0634\u0629';
      }
      try { localStorage.setItem('gebo_compact_view', enable ? '1' : '0'); } catch(e) {}
    }
    function shouldForceCompact() {
      return window.innerHeight <= 800 || window.innerWidth <= 1100;
    }
    function shouldAutoCompact() {
      return window.innerWidth <= 1280 || window.innerHeight <= 800;
    }
    // Restore saved preference
    try {
      var saved = localStorage.getItem('gebo_compact_view');
      if (saved === '1') {
        applyCompactView(true);
      } else if (saved === '0') {
        applyCompactView(shouldForceCompact());
      } else if (shouldAutoCompact()) {
        applyCompactView(true);
      }
    } catch(e) {}
    // Re-fit to screen on resize when no explicit preference is saved
    try {
      if (localStorage.getItem('gebo_compact_view') === null) {
        window.addEventListener('resize', function() {
          applyCompactView(shouldAutoCompact());
        });
      }
    } catch(e) {}
    btnViewMode.addEventListener('click', function() {
      applyCompactView(!document.body.classList.contains('compact-view'));
    });
  }

  // Theme Toggle
  btnThemeToggle.addEventListener('click', function() {
    var isDark = document.body.getAttribute('data-theme') !== 'light';
    document.body.setAttribute('data-theme', isDark ? 'light' : 'dark');
    btnThemeToggle.innerHTML = isDark ? '\u2600\uFE0F \u0627\u0644\u0636\u0648\u0621 \u0627\u0644\u0641\u0627\u062A\u062D' : '\u{1F319} \u0627\u0644\u0648\u0636\u0639 \u0627\u0644\u062F\u0627\u0643\u0646';
  });

  // Export Report
  btnPrintReport.innerHTML = '\u{1F4C4} \u062A\u0642\u0631\u064A\u0631 PDF';
  btnPrintReport.addEventListener('click', function() {
    if (typeof html2pdf !== 'undefined') {
      window.generatePDFReport();
    } else if (currentAnalysis && window.ReportGenerator) {
      var report = ReportGenerator.generateJSONReport(currentAnalysis, editorTextarea.value);
      ReportGenerator.downloadReport(report, 'html', 'GEBO-report');
    } else {
      window.print();
    }
  });

  // Auto-save text to localStorage
  var autoSaveKey = 'gebo_editor_text';
  var savedText = localStorage.getItem(autoSaveKey);
  if (savedText && !editorTextarea.value) {
    editorTextarea.value = savedText;
    updateWordStats();
  }
  editorTextarea.addEventListener('input', function() {
    try { localStorage.setItem(autoSaveKey, editorTextarea.value); } catch(e) {}
  });

  // Analysis history
  var historyKey = 'gebo_analysis_history';
  var currentAbortController = null;

  function saveAnalysisToHistory(analysis, text) {
    try {
      var history = JSON.parse(localStorage.getItem(historyKey) || '[]');
      history.unshift({
        timestamp: Date.now(),
        plagiarismPercent: analysis.plagiarism.overallPlagiarismPercent,
        aiPercent: analysis.aiDetection.overallAiPercent,
        verdict: analysis.verdict.status,
        textPreview: (text || '').substring(0, 100),
        riskLevel: analysis.verdict.riskLevel || 'unknown'
      });
      if (history.length > 20) history = history.slice(0, 20);
      localStorage.setItem(historyKey, JSON.stringify(history));
    } catch(e) {}
  }

  function renderHistory() {
    var container = document.getElementById('historyContainer');
    if (!container) return;
    try {
      var history = JSON.parse(localStorage.getItem(historyKey) || '[]');
      if (history.length === 0) { container.style.display = 'none'; return; }
      container.style.display = 'block';
      var html = '<h4 style="font-size:13px;margin-bottom:8px;color:var(--text-secondary);">\u0622\u062E\u0631 \u0627\u0644\u062A\u062D\u0627\u0644\u064A\u0644</h4>';
      html += '<div style="display:flex;flex-direction:column;gap:4px;max-height:180px;overflow-y:auto;">';
      history.forEach(function(item, idx) {
        var date = new Date(item.timestamp);
        var timeStr = date.toLocaleTimeString('ar-SA', {hour:'2-digit',minute:'2-digit'});
        var statusColors = {ORIGINAL:'#10b981',PLAGIARIZED:'#f59e0b',MIXED:'#3b82f6',AI_GENERATED:'#ef4444'};
        var color = statusColors[item.verdict] || '#6b7280';
        html += '<div style="display:flex;align-items:center;gap:6px;padding:4px 6px;background:var(--bg-input);border-radius:4px;font-size:11px;border-' + (document.dir === 'rtl' ? 'right' : 'left') + ':2px solid ' + color + ';">' +
          '<span style="color:' + color + ';font-weight:600;white-space:nowrap;">' + item.plagiarismPercent + '% / ' + item.aiPercent + '%</span>' +
          '<span style="color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;">' + item.textPreview + '</span>' +
          '<span style="color:var(--text-dim);font-size:10px;">' + timeStr + '</span></div>';
      });
      html += '</div>';
      container.innerHTML = html;
    } catch(e) {}
  }

  // Spinner with stages
  var analysisStageMap = {
    'nlp': 15,
    'fingerprint': 25,
    'db_search': 40,
    'web_search': 65,
    'ai_detection': 80,
    'complete': 100
  };
  var currentProgressBar = null;

  function showSpinner(msg, stage) {
    spinnerMsg.innerText = msg;
    spinnerOverlay.classList.add('active');
    if (!currentProgressBar) {
      currentProgressBar = document.createElement('div');
      currentProgressBar.className = 'progress-bar';
      currentProgressBar.style.cssText = 'width:0%;height:3px;background:linear-gradient(90deg,#6366f1,#a855f7);transition:width 0.5s;border-radius:2px;margin-top:8px;';
      var parent = spinnerMsg.parentNode;
      if (!parent.querySelector('.progress-bar')) {
        parent.appendChild(currentProgressBar);
      }
    }
    if (stage && analysisStageMap[stage]) {
      currentProgressBar.style.width = analysisStageMap[stage] + '%';
    }
  }

  function hideSpinner() {
    if (currentProgressBar) {
      currentProgressBar.style.width = '100%';
      setTimeout(function() {
        spinnerOverlay.classList.remove('active');
        if (currentProgressBar && currentProgressBar.parentNode) {
          currentProgressBar.parentNode.removeChild(currentProgressBar);
        }
        currentProgressBar = null;
      }, 300);
    } else {
      spinnerOverlay.classList.remove('active');
    }
  }

  // Cancel analysis
  function cancelAnalysis() {
    if (currentAbortController) {
      currentAbortController.abort();
      currentAbortController = null;
    }
    hideSpinner();
  }

  // Add cancel button to spinner
  (function() {
    var cancelBtn = document.createElement('button');
    cancelBtn.innerText = '\u0625\u0644\u063A\u0627\u0621';
    cancelBtn.style.cssText = 'display:block;margin:10px auto 0;padding:6px 20px;background:rgba(239,68,68,0.2);color:#ef4444;border:1px solid rgba(239,68,68,0.3);border-radius:8px;font-size:13px;cursor:pointer;font-family:inherit;';
    cancelBtn.addEventListener('click', cancelAnalysis);
    var spinnerParent = document.querySelector('.spinner-overlay');
    if (spinnerParent) spinnerParent.appendChild(cancelBtn);
  })();

  // Override runAnalysis to add progress stages and history
  var originalRunAnalysis = runAnalysis;
  runAnalysis = async function() {
    var text = editorTextarea.value;
    if (!text || !text.trim()) {
      alert("\u0627\u0644\u0631\u062C\u0627\u0621 \u062A\u0631\u0642\u064A\u0645 \u0627\u0644\u0646\u0635 \u0623\u0648 \u0627\u0644\u0644\u0635\u0642 \u0628\u0647 \u0644\u0644\u062A\u062D\u0644\u064A\u0644.");
      return;
    }

    currentAbortController = new AbortController();
    showSpinner("\u062C\u0627\u0631\u064D \u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u062A\u062D\u0644\u064A\u0644...", 'nlp');

    var usedBackend = false;
    try {
      showSpinner("\u062C\u0627\u0631\u064D \u0627\u0644\u0628\u062D\u062B \u0641\u064A \u0642\u0627\u0639\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A...", 'db_search');
      var compareUrl = urlCompareInput.value.trim() || '';
      var resp = await fetch(API_BASE + '/api/analyze-full', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(Object.assign({ text: text, url: compareUrl }, getExclusionBody())),
        signal: currentAbortController.signal,
      });
      if (resp.ok) {
        showSpinner("\u062C\u0627\u0631\u064D \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064A...", 'ai_detection');
        var data = await resp.json();
        if (data && data.verdict) {
          currentAnalysis = mapBackendResult(data);
          usedBackend = true;
        }
      }
    } catch (err) {
      if (err.name === 'AbortError') { hideSpinner(); return; }
      console.warn('Combined analyze failed, trying DB-only:', err.message || err);
    }

    if (!usedBackend) {
      try {
        showSpinner("\u062C\u0627\u0631\u064D \u0627\u0644\u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0645\u062D\u0644\u064A...", 'ai_detection');
        var resp2 = await fetch(API_BASE + '/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify(Object.assign({ text: text }, getExclusionBody())),
          signal: currentAbortController.signal,
        });
        if (resp2.ok) {
          var data2 = await resp2.json();
          if (data2 && data2.verdict) {
            currentAnalysis = mapBackendResult(data2);
            usedBackend = true;
          }
        }
      } catch (err2) {
        if (err2.name === 'AbortError') { hideSpinner(); return; }
        console.warn('Backend unavailable, using client-side detection');
      }
    }

    if (!usedBackend) {
      try {
        currentAnalysis = await window.integrityDetector.analyzeText(text);
      } catch (e) {
        console.error('Client-side detection error:', e);
        alert("\u062E\u0637\u0623 \u0641\u064A \u0627\u0643\u062A\u0634\u0627\u0641 \u0627\u0644\u0627\u0646\u062A\u062D\u0627\u0644");
        hideSpinner();
        return;
      }
    }

    showSpinner("\u062C\u0627\u0631\u064D \u0639\u0631\u0636 \u0627\u0644\u0646\u062A\u0627\u0626\u062C...", 'complete');
    renderResults(currentAnalysis);
    saveAnalysisToHistory(currentAnalysis, text);
    renderHistory();
    currentAbortController = null;
    hideSpinner();
  };

  // WebSocket streaming analysis
  async function runStreamAnalysis(text) {
    var wsBase = API_BASE.replace(/^http/, 'ws');
    var wsUrl = wsBase + '/api/analyze-stream';
    var ws;

    try {
      ws = new WebSocket(wsUrl);

      await new Promise(function(resolve, reject) {
        var timeout = setTimeout(function() { reject(new Error('WebSocket timeout')); }, 10000);

        ws.onopen = function() {
          clearTimeout(timeout);
          ws.send(JSON.stringify({ text: text }));
          resolve();
        };

        ws.onerror = function(err) {
          clearTimeout(timeout);
          reject(new Error('WebSocket connection failed'));
        };
      });

      var stages = {};
      var bookData = null;

      await new Promise(function(resolve, reject) {
        ws.onmessage = function(event) {
          var msg = JSON.parse(event.data);

          if (msg.stage === 'error') {
            reject(new Error(msg.message));
            return;
          }

          if (msg.stage === 'complete') {
            bookData = msg.book_analysis;
            resolve();
            return;
          }

          // Update progress bar / spinner
          if (msg.progress && currentProgressBar) {
            currentProgressBar.style.width = msg.progress + '%';
          }
          if (msg.message && spinnerMsg) {
            spinnerMsg.innerText = msg.message;
          }

          // Store stage results
          stages[msg.stage] = msg.data || msg;
        };

        ws.onerror = function(err) { reject(err); };
        ws.onclose = function() { resolve(); };
      });

      ws.close();
      return { stages: stages, book_analysis: bookData };

    } catch (e) {
      if (ws) try { ws.close(); } catch(ex) {}
      throw e;
    }
  }

  // Override runAnalysis to try WebSocket first for long texts
  var wsRunAnalysis = runAnalysis;
  runAnalysis = async function() {
    var text = editorTextarea.value;
    if (!text || !text.trim()) {
      alert("\u0627\u0644\u0631\u062C\u0627\u0621 \u062A\u0631\u0642\u064A\u0645 \u0627\u0644\u0646\u0635 \u0623\u0648 \u0627\u0644\u0644\u0635\u0642 \u0628\u0647 \u0644\u0644\u062A\u062D\u0644\u064A\u0644.");
      return;
    }

    var isLong = text.split(/\s+/).length > 5000;
    var usedStreaming = false;

    // Use WebSocket for long texts
    if (isLong) {
      try {
        currentAbortController = new AbortController();
        showSpinner("\u062C\u0627\u0631\u064D \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0646\u0635 \u0627\u0644\u0637\u0648\u064A\u0644 \u0639\u0628\u0631 WebSocket...", 'nlp');

        var result = await runStreamAnalysis(text);
        usedStreaming = true;

        var s = result.stages;
        // Reconstruct the analysis result from stages
        var nlpData = s.nlp_done ? s.nlp_done.data || {} : {};
        var plagData = s.db_search_done ? s.db_search_done.data || {} : {};
        var aiData = s.ai_detection_done ? s.ai_detection_done.data || {} : {};
        var verdictData = s.verdict ? s.verdict.data || {} : {};

        var analysis = {
          verdict: {
            status: verdictData.status || 'ORIGINAL',
            title: verdictData.status === 'ORIGINAL' ? '\u0645\u062D\u062A\u0648\u0649 \u0623\u0635\u0644\u064A' : verdictData.status === 'AI_GENERATED' ? '\u0645\u062D\u062A\u0648\u0649 \u0645\u0648\u0644\u062F \u0628\u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064A' : '\u0645\u062D\u062A\u0648\u0649 \u0645\u062E\u062A\u0644\u0637',
            subtitle: '\u062A\u062D\u0644\u064A\u0644 \u062A\u062F\u0641\u0642\u064A',
            badgeClass: verdictData.status === 'ORIGINAL' ? 'badge-ok' : verdictData.status === 'AI_GENERATED' ? 'badge-danger' : 'badge-warning',
            writingQuality: verdictData.writing_quality || '-',
            riskLevel: verdictData.risk_level || 'unknown',
            recommendations: verdictData.recommendations || []
          },
          plagiarism: {
            overallPlagiarismPercent: plagData.overall_percent || 0,
            sourceBreakdown: [],
            web_matches: []
          },
          aiDetection: {
            overallAiPercent: aiData.overall_percent || 0,
            burstinessScore: 0,
            transitionCount: 0,
            ttrPercent: nlpData.ttr ? (nlpData.ttr * 100).toFixed(1) : '0',
            confidence: aiData.confidence || 0,
            reasons: aiData.reasons || [],
            evidence: aiData.evidence || [],
            entropy: aiData.entropy || {},
            rhythm: {},
            vocabularyDiversity: {}
          },
          highlightedHtml: '',
          metrics: {
            readabilityGrade: '-',
            vocabularyRichness: nlpData.ttr ? (nlpData.ttr * 100).toFixed(1) : '0',
            passiveVoiceRatio: '-',
            entropy: aiData.entropy ? aiData.entropy.char_entropy || '-' : '-',
            wordEntropy: aiData.entropy ? aiData.entropy.word_entropy || '-' : '-',
            rhythmVariety: '-',
            vocabDiversity: '-',
            avgWordLength: '-',
            wordLengthStd: '-'
          },
          bookAnalysis: result.book_analysis,
          exclusions: result.exclusions || null
        };

        currentAnalysis = analysis;
        renderResults(currentAnalysis);
        saveAnalysisToHistory(currentAnalysis, text);
        renderHistory();
        hideSpinner();
        return;

      } catch (wsErr) {
        console.warn('WebSocket streaming failed, falling back:', wsErr.message || wsErr);
        usedStreaming = false;
      }
    }

    // Fallback to original HTTP-based analysis
    await wsRunAnalysis();
  };

  function findContextInOriginal(snippet) {
    if (!snippet || !editorTextarea) return '';
    var fullText = editorTextarea.value;
    var words = snippet.split(/\s+/).filter(function(w) { return w.length > 2; });
    if (words.length === 0) return snippet.substring(0, 200);
    var firstWord = words[0];
    var lastWord = words[words.length - 1];
    // Find a window around the first significant word
    var idx = fullText.indexOf(firstWord);
    if (idx < 0) return snippet.substring(0, 200);
    var start = Math.max(0, idx - 50);
    var end = Math.min(fullText.length, idx + 350);
    return fullText.substring(start, end);
  }

  function highlightOverlap(str1, str2) {
    if (!str1 || !str2) return escapeHtml(str1 || '');
    var words1 = str1.split(/\s+/);
    var words2 = str2.split(/\s+/);
    var set2 = {};
    words2.forEach(function(w) { if (w.length > 2) set2[w.toLowerCase()] = true; });
    return words1.map(function(w) {
      if (w.length > 2 && set2[w.toLowerCase()]) {
        return '<mark class="overlap-word">' + escapeHtml(w) + '</mark>';
      }
      return escapeHtml(w);
    }).join(' ');
  }

  window.toggleSideBySide = function(idx, snippet) {
    var panel = document.getElementById('sideBySide_' + idx);
    if (!panel) return;
    if (panel.style.display !== 'none') {
      panel.style.display = 'none';
      return;
    }
    panel.style.display = 'flex';
    // Fill original text column
    var origEl = document.getElementById('sbsOriginal_' + idx);
    if (origEl) {
      var context = findContextInOriginal(snippet);
      origEl.innerHTML = highlightOverlap(context, snippet);
    }
  };

  window.generatePDFReport = function() {
    if (!currentAnalysis) {
      alert('\u0644\u0627 \u064A\u0648\u062C\u062F \u062A\u062D\u0644\u064A\u0644 \u0644\u062A\u0635\u062F\u064A\u0631\u0647. \u0627\u0634\u063A\u0644 \u0627\u0644\u062A\u062D\u0644\u064A\u0644 \u0623\u0648\u0644\u0627\u064B.');
      return;
    }
    showSpinner('\u062C\u0627\u0631\u064D \u062A\u0648\u0644\u064A\u062F \u062A\u0642\u0631\u064A\u0631 PDF...');
    var a = currentAnalysis;
    var textSample = currentOriginalText || editorTextarea.value;
    var plagPct = (a.plagiarism && a.plagiarism.overallPlagiarismPercent) || 0;
    var aiPct = (a.aiDetection && a.aiDetection.overallAiPercent) || 0;
    var aiConf = (a.aiDetection && a.aiDetection.confidence) || 0;
    var reasons = (a.aiDetection && a.aiDetection.reasons) || [];
    var sources = (a.plagiarism && a.plagiarism.sourceBreakdown) || [];
    var webMatches = (a.plagiarism && a.plagiarism.web_matches) || [];

    var reportHtml = '<div id="pdfReport" style="direction:rtl;font-family:DejaVu Sans,Noto Kufi Arabic,Arial,sans-serif;padding:30px;background:#fff;color:#1e293b;max-width:800px;margin:0 auto;">' +
      '<div style="text-align:center;border-bottom:3px solid #6366f1;padding-bottom:20px;margin-bottom:24px;">' +
      '<h1 style="font-size:24px;margin:0;color:#4338ca;">\u062A\u0642\u0631\u064A\u0631 \u0627\u0644\u0623\u0635\u0627\u0644\u0629</h1>' +
      '<p style="font-size:13px;color:#64748b;margin:4px 0 0;">Originality Report &mdash; \u062C\u0640\u0628\u0648 \u0644\u0644\u0646\u0635\u0648\u0635 \u0627\u0644\u0630\u0643\u064A\u0629</p>' +
      '</div>' +
      '<div style="display:flex;gap:20px;margin-bottom:24px;">' +
      '<div style="flex:1;text-align:center;padding:16px;border-radius:12px;background:#f1f5f9;">' +
      '<div style="font-size:36px;font-weight:800;color:' + (plagPct > 30 ? '#ef4444' : plagPct > 10 ? '#f59e0b' : '#10b981') + ';">' + plagPct + '%</div>' +
      '<div style="font-size:13px;color:#64748b;margin-top:4px;">\u0646\u0633\u0628\u0629 \u0627\u0644\u0627\u0634\u062A\u0628\u0627\u0647</div>' +
      '</div>' +
      '<div style="flex:1;text-align:center;padding:16px;border-radius:12px;background:#f1f5f9;">' +
      '<div style="font-size:36px;font-weight:800;color:' + (aiPct > 40 ? '#ef4444' : aiPct > 20 ? '#f59e0b' : '#10b981') + ';">' + aiPct + '%</div>' +
      '<div style="font-size:13px;color:#64748b;margin-top:4px;">\u0627\u062D\u062A\u0645\u0627\u0644\u064A\u0629 \u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064A</div>' +
      '</div>' +
      '<div style="flex:1;text-align:center;padding:16px;border-radius:12px;background:#f1f5f9;">' +
      '<div style="font-size:36px;font-weight:800;color:' + (aiConf > 0.7 ? '#ef4444' : aiConf > 0.4 ? '#f59e0b' : '#10b981') + ';">' + (aiConf * 100).toFixed(0) + '%</div>' +
      '<div style="font-size:13px;color:#64748b;margin-top:4px;">\u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u062B\u0642\u0629</div>' +
      '</div>' +
      '</div>';

    // Sources section
    if (sources.length > 0) {
      reportHtml += '<h2 style="font-size:16px;color:#4338ca;margin:16px 0 12px;border-bottom:1px solid #e2e8f0;padding-bottom:8px;">\u0627\u0644\u0645\u0635\u0627\u062F\u0631 \u0627\u0644\u0645\u0637\u0627\u0628\u0642\u0629</h2>';
      sources.slice(0, 10).forEach(function(src) {
        reportHtml += '<div style="padding:10px 12px;margin-bottom:8px;background:#f8fafc;border-radius:8px;border-right:3px solid #6366f1;">' +
          '<div style="font-weight:600;font-size:14px;">' + (src.title || '\u0645\u0635\u062F\u0631') + '</div>' +
          '<div style="font-size:12px;color:#64748b;margin-top:2px;">' + (src.authors || '') + ' (' + (src.year || '') + ')</div>' +
          '<div style="font-size:12px;color:#ef4444;margin-top:4px;">' + src.similarityPercent + '% \u0645\u0637\u0627\u0628\u0642\u0629</div>' +
          '</div>';
      });
    }

    // Web matches section
    if (webMatches.length > 0) {
      reportHtml += '<h2 style="font-size:16px;color:#4338ca;margin:16px 0 12px;border-bottom:1px solid #e2e8f0;padding-bottom:8px;">\u0645\u0635\u0627\u062F\u0631 \u0648\u064A\u0628 ' + webMatches.length + '</h2>';
      webMatches.slice(0, 10).forEach(function(m) {
        reportHtml += '<div style="padding:10px 12px;margin-bottom:8px;background:#f8fafc;border-radius:8px;border-right:3px solid #f59e0b;">' +
          '<div style="font-weight:600;font-size:12px;">' + (m.page_title || m.url || '\u0631\u0627\u0628\u0637') + '</div>' +
          '<div style="font-size:11px;color:#64748b;margin-top:2px;word-break:break-all;">' + (m.url || '') + '</div>' +
          '<div style="font-size:12px;color:#f59e0b;margin-top:4px;">' + (m.similarity || '') + '% \u0645\u0637\u0627\u0628\u0642\u0629 &bull; ' + (m.match_type || '') + '</div>' +
          '</div>';
      });
    }

    // AI Evidence
    if (reasons.length > 0) {
      reportHtml += '<h2 style="font-size:16px;color:#4338ca;margin:16px 0 12px;border-bottom:1px solid #e2e8f0;padding-bottom:8px;">\u0623\u062F\u0644\u0629 \u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064A</h2>';
      reasons.forEach(function(r) {
        reportHtml += '<div style="padding:6px 12px;font-size:12px;color:#475569;">&bull; ' + r + '</div>';
      });
    }

    // Footer
    reportHtml += '<div style="text-align:center;margin-top:32px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;">' +
      '\u062C\u0640\u0628\u0648 \u0644\u0644\u0646\u0635\u0648\u0635 \u0627\u0644\u0630\u0643\u064A\u0629 &mdash; \u062C\u0645\u064A\u0639 \u0627\u0644\u062D\u0642\u0648\u0642 \u0645\u062D\u0641\u0648\u0638\u0629 \u00A9 2026 \u062F. \u0647\u0627\u0646\u064A \u0645\u062D\u0645\u062F &mdash; \u062E\u0628\u064A\u0631 \u0627\u0644\u0623\u0645\u0646 \u0627\u0644\u0633\u064A\u0628\u0631\u0627\u0646\u064A \u0627\u0644\u0623\u0648\u0644' +
      '</div></div>';

    // Generate PDF
    var opt = {
      margin: [0.5, 0.5, 0.5, 0.5],
      filename: 'GEBO_originality_report_' + new Date().toISOString().slice(0, 10) + '.pdf',
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, letterRendering: true },
      jsPDF: { unit: 'in', format: 'a4', orientation: 'portrait' }
    };
    var workArea = document.createElement('div');
    workArea.innerHTML = reportHtml;
    workArea.style.position = 'absolute';
    workArea.style.left = '-9999px';
    workArea.style.top = '0';
    document.body.appendChild(workArea);
    html2pdf().set(opt).from(workArea).save().then(function() {
      document.body.removeChild(workArea);
      hideSpinner();
    }).catch(function(err) {
      console.error('PDF generation error:', err);
      document.body.removeChild(workArea);
      hideSpinner();
      alert('\u0641\u0634\u0644 \u062A\u0648\u0644\u064A\u062F \u0627\u0644\u062A\u0642\u0631\u064A\u0631: ' + (err.message || err));
    });
  };

  function escapeHtml(str) {
    return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }

  function safeUrl(url) {
    if (!url) return '#';
    try {
      var parsed = new URL(url, window.location.href);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return escapeHtml(parsed.href);
      }
    } catch (e) {}
    return '#';
  }

  function eventArg(value) {
    // Produce a JS single-quoted string literal safe to inline in an HTML
    // attribute. Quote chars are JS-escaped (\x27/\x22) so the HTML parser's
    // entity decoding can never break out of the attribute or the JS string.
    var s = String(value == null ? '' : value);
    s = s.replace(/\\/g, '\\\\').replace(/'/g, '\\x27').replace(/"/g, '\\x22');
    s = s.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
    s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return "'" + s + "'";
  }

  window.copyCitation = function(citationText) {
    navigator.clipboard.writeText(citationText).then(function() {
      alert("\u062A\u0645 \u0646\u0633\u062E \u0627\u0644\u0625\u0634\u0647\u0627\u062F:\n\n" + citationText);
    });
  };
});

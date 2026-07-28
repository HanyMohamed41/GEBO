/**
 * File Parser Module - GEBO Smart Text Suite
 * Handles .docx, .pdf, .odt, .rtf, .html, and text file extraction
 */

class FileParser {
  constructor() {
    this.pdfjsLib = window['pdfjs-dist/build/pdf'] || window.pdfjsLib;
    if (this.pdfjsLib) {
      this.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
  }

  async parseFile(file, onProgress) {
    if (!file) throw new Error("No file provided");
    onProgress = onProgress || function() {};

    var fileName = file.name;
    var fileExt = fileName.split('.').pop().toLowerCase();
    var text = "";

    onProgress(10);

    try {
      if (fileExt === 'docx') {
        text = await this.parseDocx(file, onProgress);
      } else if (fileExt === 'pdf') {
        text = await this.parsePdf(file, onProgress);
      } else if (fileExt === 'odt') {
        text = await this.parseOdt(file, onProgress);
      } else if (fileExt === 'rtf') {
        text = await this.parseRtf(file, onProgress);
      } else if (fileExt === 'html' || fileExt === 'htm') {
        text = await this.parseHtmlFile(file, onProgress);
      } else if (['txt', 'md', 'csv'].indexOf(fileExt) !== -1) {
        text = await this.parseText(file, onProgress);
      } else {
        throw new Error("\u0635\u064A\u063A\u0629 \u0645\u0644\u0641 \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645\u0629 (." + fileExt + "). \u0627\u0631\u0641\u0639 \u0645\u0644\u0641 .docx \u0623\u0648 .pdf \u0623\u0648 .odt \u0623\u0648 .rtf \u0623\u0648 .html \u0623\u0648 .txt.");
      }

      onProgress(100);
      var cleanText = text.trim();
      cleanText = this.cleanArabicText(cleanText);
      var wordCount = cleanText ? cleanText.split(/\s+/).length : 0;

      return {
        text: cleanText,
        fileName: fileName,
        fileType: fileExt.toUpperCase(),
        wordCount: wordCount
      };
    } catch (err) {
      console.error("File parse error:", err);
      throw err;
    }
  }

  async parseDocx(file, onProgress) {
    onProgress(30);
    var arrayBuffer = await file.arrayBuffer();
    onProgress(60);

    if (window.mammoth) {
      var result = await window.mammoth.extractRawText({ arrayBuffer: arrayBuffer });
      return result.value || "";
    } else {
      var decoder = new TextDecoder('utf-8');
      var decoded = decoder.decode(arrayBuffer);

      // Handle Arabic bidirectional text markers and direction spans
      decoded = decoded.replace(/<w:rtl\s+\/>/g, '');
      decoded = decoded.replace(/<w:bidi\s+\/>/g, '');
      decoded = decoded.replace(/<w:lang\s+[^>]*ar[^>]*\/>/g, '');
      decoded = decoded.replace(/<w:jc\s+[^>]*\s*w:jc="right"[^>]*\/>/g, '');

      var textMatches = decoded.match(/<w:t[^>]*>(.*?)<\/w:t>/g) || [];
      return textMatches.map(function(m) {
        return m.replace(/<[^>]+>/g, '');
      }).join(' ');
    }
  }

  async parsePdf(file, onProgress) {
    onProgress(20);
    var arrayBuffer = await file.arrayBuffer();

    var pdfjs = window['pdfjs-dist/build/pdf'] || window.pdfjsLib;
    if (!pdfjs) {
      throw new Error("\u0645\u0639\u062A\u0645\u0631 \u0645\u0639\u0627\u0644\u062C\u0629 \u0627\u0644\u0645\u0644\u0641\u0627\u062A \u0644\u0645 \u064A\u062A\u0645 \u062A\u062D\u0645\u064A\u0644\u0647. \u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u062A\u0635\u0627\u0644 \u0627\u0644\u0627\u062A\u0635\u0627\u0644.");
    }

    var loadingTask = pdfjs.getDocument({ data: arrayBuffer });
    var pdf = await loadingTask.promise;
    var numPages = pdf.numPages;
    var fullText = [];

    for (var i = 1; i <= numPages; i++) {
      var page = await pdf.getPage(i);
      var textContent = await page.getTextContent();
      var pageText = textContent.items.map(function(item) { return item.str; }).join(' ');
      fullText.push(pageText);

      var progressPercent = 20 + Math.round((i / numPages) * 70);
      onProgress(progressPercent);
    }

    return fullText.join('\n\n');
  }

  parseText(file, onProgress) {
    return new Promise(function(resolve, reject) {
      var reader = new FileReader();
      reader.onprogress = function(e) {
        if (e.lengthComputable) {
          var percent = Math.round((e.loaded / e.total) * 80);
          onProgress(percent);
        }
      };
      reader.onload = function(e) { resolve(e.target.result); };
      reader.onerror = function() { reject(new Error("\u0641\u0634\u0644 \u0642\u0631\u0627\u0621\u0629 \u0645\u0644\u0641 \u0627\u0644\u0646\u0635.")); };
      reader.readAsText(file);
      onProgress(10);
    });
  }

  async parseOdt(file, onProgress) {
    onProgress(20);
    var arrayBuffer = await file.arrayBuffer();
    onProgress(40);

    var JSZip = window.JSZip;
    if (!JSZip) {
      throw new Error("مكتبة JSZip غير متوفرة لقراءة ملفات ODT.");
    }

    var zip = await JSZip.loadAsync(arrayBuffer);
    var contentXml = await zip.file('content.xml').async('string');
    onProgress(70);

    // Strip XML tags and decode entities
    var text = contentXml
      .replace(/<text:line-break\s*\/>/g, '\n')
      .replace(/<text:tab\s*\/>/g, '\t')
      .replace(/<text:span[^>]*>/g, '')
      .replace(/<\/text:span>/g, '')
      .replace(/<text:p[^>]*>/g, '\n')
      .replace(/<\/text:p>/g, '')
      .replace(/<text:h[^>]*>/g, '\n')
      .replace(/<\/text:h>/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#x200F;/g, '')
      .replace(/&#x200E;/g, '')
      .replace(/&#\d+;/g, '');

    onProgress(90);
    return text;
  }

  async parseRtf(file, onProgress) {
    onProgress(20);
    var text = await this.parseText(file, onProgress);
    onProgress(60);

    // Strip RTF control words and groups
    var cleaned = text
      .replace(/\{\\fonttbl[^}]*\}/g, '')
      .replace(/\{\\colortbl[^}]*\}/g, '')
      .replace(/\{\\\*\\stylesheet[^}]*\}/g, '')
      .replace(/\{\\\*\\listoverridetable[^}]*\}/g, '')
      .replace(/\{[\\][^{}]*\}/g, '')
      .replace(/\\pard[^\n]*/g, '')
      .replace(/\\[a-z]+\d*\s?/g, '')
      .replace(/[{}]/g, '')
      .replace(/\\'([0-9a-fA-F]{2})/g, function(hex) {
        var code = parseInt(hex, 16);
        if (code >= 0x80) {
          try {
            return decodeURIComponent('%' + code.toString(16).padStart(2, '0'));
          } catch(e) {
            return String.fromCharCode(code);
          }
        }
        return '';
      })
      .replace(/\\line\b/g, '\n')
      .replace(/\\par\b/g, '\n')
      .replace(/\\tab\b/g, '\t')
      .replace(/\s+/g, ' ')
      .trim();

    onProgress(90);
    return cleaned;
  }

  async parseHtmlFile(file, onProgress) {
    onProgress(20);
    var text = await this.parseText(file, onProgress);
    onProgress(50);

    var parser = new DOMParser();
    var doc = parser.parseFromString(text, 'text/html');

    // Remove script and style content
    var scripts = doc.querySelectorAll('script, style, noscript');
    scripts.forEach(function(el) { el.remove(); });

    // Extract text with paragraph spacing
    var paragraphs = doc.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, li, tr, br');
    if (paragraphs.length > 0) {
      paragraphs.forEach(function(el) {
        el.appendChild(document.createTextNode('\n'));
      });
    }

    var resultText = doc.body ? doc.body.textContent : text;
    onProgress(90);
    return resultText;
  }

  cleanArabicText(text) {
    if (!text) return text;

    // Fix common mojibake patterns for Arabic UTF-8 misinterpretation
    var mojibakeMap = [
      [/Ã/g, 'ا'],
      [/Ø/g, 'ع'],
      [/Ù/g, 'ق'],
      [/Â/g, ''],
      [/â€/g, '"'],
      [/â€™/g, "'"],
      [/â€œ/g, '"'],
      [/â€\x9D/g, '"'],
      [/Ã©/g, 'é'],
      [/Ã¨/g, 'è']
    ];
    mojibakeMap.forEach(function(pair) {
      text = text.replace(pair[0], pair[1]);
    });

    // Normalize Arabic whitespace and diacritics
    text = text.replace(/[\u200B\u200C\u200D\uFEFF]/g, ''); // zero-width chars
    text = text.replace(/\u00A0/g, ' '); // non-breaking space to normal space
    text = text.replace(/\t/g, ' '); // tabs to spaces
    text = text.replace(/[ ]{3,}/g, '  '); // collapse multiple spaces
    text = text.replace(/\n\s*\n\s*\n/g, '\n\n'); // collapse triple newlines

    // Fix Arabic punctuation spacing
    text = text.replace(/\s+([،؛؟!.,])/g, '$1');

    return text;
  }
}

window.fileParser = new FileParser();

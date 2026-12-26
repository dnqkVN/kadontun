const __isTikTokMode = () => /net=tiktok/i.test(location.href);
const __isMaxMode = () => /net=max/i.test(location.href);
const __targetUrlRx = () => {
  if (__isMaxMode()) return /https?:\/\/(?:www\.|web\.)?max\.ru\/[^\s"'<>)]+/i;
  if (__isTikTokMode()) return /https?:\/\/(?:www\.|vm\.|vt\.|m\.)?tiktok\.com\/[^\s"'<>)]+/i;
  return /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/[^\s"'<>)]+/i;
};
const __isSupportedTargetUrl = (u) => {
  if (!u || typeof u !== 'string') return false;
  if (__isMaxMode()) {
    return /(?:www\.|web\.)?max\.ru\//i.test(u) && !/max\.ru\/(?:login|auth|signin|legal|about|privacy|terms)(?:\/|$)/i.test(u);
  }
  if (__isTikTokMode()) {
    return /(?:www\.|vm\.|vt\.|m\.)?tiktok\.com\//i.test(u) && !/tiktok\.com\/(?:login|signup|explore|legal|about|privacy|terms)(?:\/|$)/i.test(u);
  }
  return /instagram\.com\//i.test(u) && !/instagram\.com\/(?:accounts|explore|direct|legal|about|privacy|terms)(?:\/|$)/i.test(u);
};

async function applyFilter(preferTopReward = false, allowed = { follow: true, like: true, comment: true }, cycle = 0, forceRotate = false) {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  try {
    // MAX only has "Tham gia kênh MAX" tasks; avoid forcing Follow/Like/Comment dropdown filters
    if (__isMaxMode()) return 'ok';
    const enabledKeys = ['like', 'comment', 'follow'].filter(k => {
      if (!allowed[k]) return false;
      if (k === 'comment' && window.__prNoCommentsUntil && Date.now() < window.__prNoCommentsUntil) return false;
      return true;
    });
    if (enabledKeys.length === 0) return 'no_allowed_tasks';

    const labelHasRegexFor = (k) =>
      k === 'follow' ? /\b(?:follow|ikuti|pengikut|mengikuti)\b|theo\s*dõi/i
      : k === 'like' ? /\b(?:like|suka|disukai|menyukai)\b|thích/i
      : k === 'comment' ? /\b(?:comment|komentar|komen)\b|bình\s*luận/i
      : null;

    const buildOrder = (currentKey) => {
      const start = ((Number(cycle) || 0) % enabledKeys.length + enabledKeys.length) % enabledKeys.length;
      const rotated = [];
      for (let i = 0; i < enabledKeys.length; i++) rotated.push(enabledKeys[(start + i) % enabledKeys.length]);
      if (forceRotate && currentKey && rotated.length > 1) {
        const others = rotated.filter(k => k !== currentKey);
        others.push(currentKey);
        return others;
      }
      return rotated;
    };

    const selects = Array.from(document.querySelectorAll('select')).filter(isShown);
    for (const sel of selects) {
      const currentOpt = sel.options[sel.selectedIndex];
      const currentLabel = (currentOpt?.text || currentOpt?.value || '').toLowerCase();
      const currentSelType = /\b(?:likes?|suka|disukai|menyukai)\b|thích/i.test(currentLabel) ? 'like'
        : /\b(?:comments?|komentar|komen)\b|bình\s*luận/i.test(currentLabel) ? 'comment'
        : /\b(?:follows?|ikuti|pengikut|mengikuti)\b|theo\s*dõi/i.test(currentLabel) ? 'follow' : null;
      if (currentSelType && allowed[currentSelType] && !forceRotate) return 'ok';
      const order = buildOrder(currentSelType);
      for (const k of order) {
        const rx = labelHasRegexFor(k);
        for (const opt of sel.options) {
          const label = (opt.text || opt.value || '').toLowerCase();
          if (rx.test(label)) {
            if (forceRotate && k === currentSelType) return 'option_missing';
            sel.value = opt.value;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            return 'changed';
          }
        }
      }
      return 'option_missing';
    }

    let typeBtn = document.querySelector('button[data-go="types"], [data-go="types"]');
    if (!typeBtn) {
      typeBtn = Array.from(document.querySelectorAll('button, [role="button"], [role="combobox"]'))
        .find(b => isShown(b) && /^(?:type|tipe|jenis|loại)\b/i.test((b.innerText || b.textContent || '').trim()) && (b.innerText || '').trim().length < 40);
    }
    if (!typeBtn) return 'no_dropdown';
    if (typeBtn.disabled || typeBtn.hasAttribute('disabled')) return 'ok';

    const btnText = ((typeBtn.querySelector('b')?.textContent || '') + ' ' + (typeBtn.innerText || typeBtn.textContent || '')).toLowerCase();
    const currentSelectedType = /\b(?:likes?|suka|disukai|menyukai)\b|thích/i.test(btnText) ? 'like'
      : /\b(?:comments?|komentar|komen)\b|bình\s*luận/i.test(btnText) ? 'comment'
      : /\b(?:follows?|ikuti|pengikut|mengikuti)\b|theo\s*dõi/i.test(btnText) ? 'follow' : null;

    if (currentSelectedType && allowed[currentSelectedType] && !forceRotate) return 'ok';

    typeBtn.click();
    await new Promise(r => setTimeout(r, 450));

    const findOptionAnywhere = (regex) => {
      const candidates = Array.from(document.querySelectorAll('[role="option"], [role="menuitem"], li, button, a, div, span'));
      const found = candidates.find(el => {
        if (el === typeBtn || el.contains(typeBtn) || typeBtn.contains(el)) return false;
        if (!isShown(el)) return false;
        const r = el.getBoundingClientRect();
        if (r.height < 16 || r.height > 80 || r.width < 40) return false;
        const attr = (el.getAttribute('data-val') || el.getAttribute('data-value') || el.getAttribute('data-type') || '').trim();
        const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        return (attr && regex.test(attr)) || (t.length > 0 && t.length <= 40 && regex.test(t));
      });
      return found ? (found.closest('button, a, li, [role="option"], [role="menuitem"]') || found) : null;
    };

    const order = buildOrder(currentSelectedType);
    for (const k of order) {
      const opt = findOptionAnywhere(labelHasRegexFor(k));
      if (opt) {
        if (forceRotate && k === currentSelectedType) {
          try { typeBtn.click(); } catch {}
          return 'option_missing';
        }
        opt.click();
        await new Promise(r => setTimeout(r, 500));
        return 'changed';
      }
    }

    try { typeBtn.click(); } catch {}
    return 'option_missing';
  } catch (e) {
    return 'error:' + e.message;
  }
}

function hasInProgressTask() {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  try {
    const pageText = (document.body.innerText || '').toLowerCase();
    if (
      pageText.includes('you have another task in progress') ||
      pageText.includes('task in progress') ||
      /tugas lain sedang berjalan|tugas sedang berjalan|dalam proses|nhiệm vụ khác đang thực hiện|nhiệm vụ đang thực hiện|đang tiến hành/.test(pageText)
    ) return true;
    const allBtns = Array.from(document.querySelectorAll('button, [role="button"], a, div, span')).filter(el => isShown(el) && (el.innerText || '').trim().length <= 60);
    return allBtns.some(b => /cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|(?:check|periksa|cek|kiểm\s*tra).*(?:follow|like|comment|ikuti|suka|komentar|komen|theo\s*dõi|thích|bình\s*luận)/i.test(b.textContent || ''));
  } catch {
    return false;
  }
}

function checkAndOpenExistingTask() {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  try {
    const allBtns = Array.from(document.querySelectorAll('button, [role="button"], a, div, span')).filter(el => isShown(el) && (el.innerText || '').trim().length <= 65);
    const alreadyOpen = allBtns.some(b => /cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|(?:check|periksa|cek|kiểm\s*tra).*(?:follow|ikuti|like|suka|comment|komentar|theo\s*dõi|thích|bình\s*luận)|add\s*screenshot|tambahkan?\s*tangkapan\s*layar|thêm\s*ảnh\s*chụp|confirm your|konfirmasi|xác\s*nhận/i.test(b.textContent || ''));
    if (alreadyOpen) return 'already_open';

    const openThatBtn = allBtns.find(b => /open\s+that\s+task|buka\s+tugas\s+(?:itu|tersebut)|mở\s+nhiệm\s+vụ\s+(?:đó|này)/i.test((b.textContent || '').trim()));
    if (openThatBtn) {
      openThatBtn.click();
      return 'clicked_open';
    }

    const pageText = (document.body.innerText || '').toLowerCase();
    if (pageText.includes('task in progress') || /tugas sedang berjalan|sedang dikerjakan|nhiệm vụ đang thực hiện/.test(pageText)) {
      const continueBtn = allBtns.find(b => /^(?:continue|lanjutkan|lanjut|tiếp\s*tục)$/i.test((b.textContent || '').trim()));
      if (continueBtn) {
        continueBtn.click();
        return 'clicked_open';
      }
    }
    return 'none';
  } catch {
    return 'none';
  }
}

function inspectActivePanel() {
  const collectAllNodes = (root = document) => {
    const out = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 1) out.push(node);
      if (node.shadowRoot) walk(node.shadowRoot);
      const kids = node.children || node.childNodes || [];
      for (let i = 0; i < kids.length; i++) walk(kids[i]);
    };
    walk(root);
    return out;
  };
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  try {
    const panelEl = findActiveTaskScope();
    const allNodes = collectAllNodes(panelEl);
    const docNodes = panelEl === document.body ? allNodes : collectAllNodes(document.body);
    const rawText = (panelEl.innerText || document.body.innerText || '');
    const lowerText = rawText.toLowerCase();

    const hasActiveTask = /cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|(?:check|periksa|cek|kiểm\s*tra).*(?:follow|ikuti|like|suka|comment|komentar|theo\s*dõi|thích|bình\s*luận|lượt\s*theo\s*dõi|lượt\s*thích)|in progress|sedang berjalan|đang thực hiện|đang làm|submit proof|upload|kirim bukti|unggah|gửi bằng chứng|tải lên|add screenshot|tambahkan?\s*tangkapan\s*layar|thêm ảnh chụp|confirm your|konfirmasi|xác nhận/i.test(lowerText);
    const isIg = __isMaxMode()
      ? (/\bmax\b|tham\s+gia\s+kênh\s+max|join\s+max/i.test(lowerText) || /net=max/i.test(location.href) || docNodes.some(el => /max\.ru/i.test(el.href || el.getAttribute?.('href') || '')))
      : (__isTikTokMode()
          ? (/tiktok/i.test(lowerText) || /net=tiktok/i.test(location.href) || docNodes.some(el => /tiktok\.com/i.test(el.href || el.getAttribute?.('href') || '')))
          : (/instagram/i.test(lowerText) || /net=instagram/i.test(location.href) || docNodes.some(el => /instagram\.com/i.test(el.href || el.getAttribute?.('href') || ''))));

    let taskType = 'follow';
    if (/\blike on (?:instagram|tiktok)\b|open the (?:post|video) and like|confirm your like|check my like|suka\s+(?:di|pada)\s+(?:instagram|tiktok)|buka (?:postingan|video).*suka|konfirmasi suka|periksa suka|thích\s+(?:trên|ở)\s+(?:instagram|tiktok)|mở\s+(?:bài\s+viết|video).*thích|xác\s+nhận.*thích|kiểm\s+tra.*thích/i.test(lowerText)) taskType = 'like';
    else if (/\bcomment on instagram\b|open the post and comment|leave a comment|komentar(?:\s+khusus)?\s+(?:di|pada)\s+instagram|buka postingan.*(?:komentar|komen)|tinggalkan komentar|tempel.*komentar|bình\s+luận\s+(?:trên|ở)\s+instagram|mở\s+bài\s+viết.*bình\s+luận|để\s+lại\s+bình\s+luận/i.test(lowerText)) taskType = 'comment';
    else if (/\bfollow on (?:instagram|tiktok)\b|open the profile and follow|confirm your follow|check my follow|ikuti\s+(?:di|pada)\s+(?:instagram|tiktok)|buka profil.*ikuti|konfirmasi ikuti|periksa ikuti|theo\s+dõi\s+(?:trên|ở)\s+(?:instagram|tiktok)|mở\s+trang\s+cá\s+nhân.*theo\s+dõi|xác\s+nhận.*theo\s+dõi|kiểm\s+tra.*theo\s+dõi/i.test(lowerText)) taskType = 'follow';

    const sanitized = lowerText.replace(/no screenshot is needed|tidak perlu tangkapan layar|tanpa tangkapan layar|tangkapan layar tidak diperlukan|tidak butuh screenshot|tidak memerlukan screenshot|không cần ảnh chụp màn hình|không yêu cầu ảnh chụp màn hình/gi, '');
    const needsProof = docNodes.some(el => el.tagName === 'INPUT' && el.type === 'file') ||
      /(submit proof|upload proof|upload screenshot|send screenshot|attach|screenshot required|kirim bukti|unggah|lampirkan|upload.*photo|upload.*image|drop the screenshot|tambahkan?\s*tangkapan\s*layar|kirim\s*tangkapan\s*layar|jatuhkan\s*tangkapan\s*layar|gửi\s*bằng\s*chứng|tải\s*lên\s*ảnh|thêm\s*ảnh\s*chụp)/i.test(sanitized);

    const igLink = getInstagramLink();

    let panelDebug = '';
    if (!igLink) {
      const items = allNodes
        .filter(el => isShown(el) && ['A', 'BUTTON'].includes(el.tagName) || el.getAttribute?.('role') === 'button' || el.hasAttribute?.('data-go'))
        .map(el => {
          const t = (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 35);
          const h = (el.getAttribute?.('href') || el.getAttribute?.('data-go') || '').slice(0, 45);
          return t ? (h ? `${t}(${h})` : t) : h;
        })
        .filter(Boolean);
      panelDebug = Array.from(new Set(items)).slice(0, 8).join(' | ');
    }

    const rewardMatch = (panelEl !== document.body ? rawText : '').match(/\$\s*([0-9]+(?:\.[0-9]{2,6})?)/);
    const rewardUsd = rewardMatch ? parseFloat(rewardMatch[1]) : 0;
    return { hasActiveTask, isIg, taskType, needsProof, igLink, rewardUsd, panelDebug };
  } catch {
    return { hasActiveTask: false };
  }
}

function selectBestTaskInList(minEnabled, minValue, allowed = { follow: true, like: true, comment: true }, skipCounts = {}) {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  try {
    const bodyLower = (document.body.innerText || '').toLowerCase();
    if (
      bodyLower.includes('you have another task in progress') ||
      /\bopen that task\b|ada tugas lain yang sedang berjalan|buka tugas (?:itu|tersebut)|nhiệm vụ khác đang thực hiện|mở nhiệm vụ (?:đó|này)/i.test(bodyLower)
    ) return { status: 'has_in_progress' };

    const isInstagramPage = __isMaxMode() || __isTikTokMode() || /net=instagram/i.test(location.href) || /\binstagram\b/i.test((document.querySelector('h1, h2, [data-go="nets"], [class*="filter"], header')?.innerText || ''));

    const priceNodes = Array.from(document.querySelectorAll('span, div, b, strong, p, button, a')).filter(el => {
      if (!isShown(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!/\$\s*[0-9]+(?:\.[0-9]+)?/.test(txt)) return false;
      return el.children.length <= 2 && txt.length <= 32;
    });

    const cardSet = new Set();
    for (const pNode of priceNodes) {
      let cur = pNode;
      for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
        if (!isShown(cur)) break;
        const r = cur.getBoundingClientRect();
        const txt = (cur.innerText || '').trim();
        const dollarMatches = txt.match(/\$\s*[0-9]+(?:\.[0-9]+)?/g) || [];
        if (dollarMatches.length > 1) break;
        if (/^(?:start|mulai|bắt\s*đầu|thực\s*hiện)\s*[·•-]?\s*\$/i.test(txt)) break;

        const nonPriceTxt = txt.replace(/\$\s*[0-9]+(?:\.[0-9]+)?/g, '').replace(/\s+/g, ' ').trim();
        if (
          dollarMatches.length === 1 &&
          nonPriceTxt.length >= 4 &&
          r.height >= 36 && r.height <= 420 &&
          r.width >= 120
        ) {
          cardSet.add(cur);
          break;
        }
        cur = cur.parentElement;
      }
    }

    if (cardSet.size === 0) {
      const fallbackEls = Array.from(document.querySelectorAll('button, a, div, li')).filter(el => {
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
        if (!isShown(el)) return false;
        const r = el.getBoundingClientRect();
        if (r.height < 36 || r.height > 420 || r.width < 120) return false;
        const txt = (el.innerText || '').trim();
        if (/^(?:start|mulai|bắt\s*đầu|thực\s*hiện)\s*[·•-]?\s*\$/i.test(txt)) return false;
        const dollarMatches = txt.match(/\$\s*[0-9]+(?:\.[0-9]+)?/g) || [];
        return dollarMatches.length === 1 && txt.replace(/\$\s*[0-9.]+/, '').trim().length >= 4;
      });
      for (const el of fallbackEls) {
        if (!fallbackEls.some(other => other !== el && el.contains(other))) {
          cardSet.add(el);
        }
      }
    }

    const allCards = Array.from(cardSet);
    const uniqueCards = allCards.filter(el => !allCards.some(other => other !== el && el.contains(other)));

    const seenPerSig = {};
    const parsed = uniqueCards.map(el => {
      const txt = (el.innerText || '').trim();
      const otherNetRx = __isMaxMode()
        ? /\b(youtube|instagram|tiktok|kick|discord|twitter|x\.com|telegram|facebook)\b/i
        : (__isTikTokMode()
            ? /\b(youtube|instagram|kick|discord|twitter|x\.com|telegram|facebook)\b/i
            : /\b(youtube|tiktok|kick|discord|twitter|x\.com|telegram|facebook)\b/i);
      if (otherNetRx.test(txt)) return null;
      if (/\b(balance|saldo|earned|pendapatan|withdraw|penarikan|deposit|số\s*dư|thu\s*nhập|rút\s*tiền)\b/i.test(txt) && !/\b(follow|like|comment|ikuti|suka|komentar|komen)\b|theo\s*dõi|thích|bình\s*luận/i.test(txt)) {
        return null;
      }

      const isIgExplicit = __isMaxMode()
        ? (/\bmax\b|tham\s+gia\s+kênh\s+max|join\s+max/i.test(txt) || !!el.querySelector('img[alt*="max" i], [class*="max" i]'))
        : (__isTikTokMode()
            ? (/tiktok/i.test(txt) || !!el.querySelector('img[alt*="tiktok" i], [class*="tiktok" i]'))
            : (/instagram/i.test(txt) || !!el.querySelector('svg, img[alt*="instagram" i], [class*="instagram" i]')));
      const isTaskActionText = /\b(follow|like|comment|ikuti|suka|komentar|komen)\b|theo\s*dõi|thích|bình\s*luận/i.test(txt);
      if (__isMaxMode() && !isIgExplicit) return null;
      if (!isIgExplicit && !isTaskActionText && !isInstagramPage) return null;

      if (/\b0\s*(?:places?|slot|kuota|chỗ|lượt)\s*(?:left|tersisa|còn\s*lại)\b|\bno\s*places?\s*left\b|\btidak\s*ada\s*(?:tempat|slot|kuota)\s*tersisa\b|\btaken\b|đã\s*hết\s*(?:lượt|chỗ)|đã\s*được\s*nhận/i.test(txt)) return null;

      let taskType = null;
      if (/(?:\b(?:like on (?:instagram|tiktok)|likes?|suka\s+(?:di|pada)\s+(?:instagram|tiktok)|menyukai|suka)\b|thích\s+(?:trên|ở)\s+(?:instagram|tiktok)|\bthích\b)/i.test(txt) && !/(?:\b(?:follow|ikuti)\b|theo\s*dõi)/i.test(txt)) taskType = 'like';
      else if (/(?:\b(?:comment|komentar|komen)\b|bình\s*luận)/i.test(txt)) taskType = 'comment';
      else if (/(?:\b(?:follow|ikuti|mengikuti)\b|theo\s*dõi)/i.test(txt)) taskType = 'follow';
      else if (isInstagramPage && isIgExplicit) taskType = 'follow';

      if (!taskType) return null;
      if (allowed && allowed[taskType] === false) return null;

      const m = txt.match(/\$\s*([0-9]+(?:\.[0-9]+)?)/);
      const reward = m ? parseFloat(m[1]) : 0;
      if (!(reward > 0)) return null;

      const attrId = (el.getAttribute('data-id') || el.getAttribute('data-task-id') || el.getAttribute('id') || el.getAttribute('href') || '').trim();
      const normTxt = txt.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 120);
      const cardSig = attrId ? `id:${taskType}:${attrId}` : `${taskType}:${reward.toFixed(4)}:${normTxt}`;
      const occ = seenPerSig[cardSig] || 0;
      seenPerSig[cardSig] = occ + 1;
      const skipLimit = Number(skipCounts && skipCounts[cardSig]) || 0;

      return { el, taskType, reward, cardSig, isSkipped: occ < skipLimit };
    }).filter(Boolean);

    if (parsed.length === 0) {
      const hasLoginInput = !!document.querySelector('input[type="password"]');
      const dbg = hasLoginInput ? 'chua_dang_nhap_pr' : `cards=0/raw=${uniqueCards.length}`;
      return { status: 'fallback', debug: dbg };
    }

    const candidates = parsed.filter(item => !item.isSkipped);
    if (candidates.length === 0) return { status: 'skipped_all', skippedCount: parsed.length };

    const pen = window.__prPenalizedBuckets;
    candidates.sort((a, b) => {
      const aPen = pen && pen.has(`${a.taskType}:${Math.round(a.reward * 10000)}`) ? 1 : 0;
      const bPen = pen && pen.has(`${b.taskType}:${Math.round(b.reward * 10000)}`) ? 1 : 0;
      if (aPen !== bPen) return aPen - bPen;
      return b.reward - a.reward;
    });
    const best = candidates[0];
    if (minEnabled && best.reward < minValue) return { status: 'below_min', highest: best.reward };

    try { best.el.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}

    // Click đúng 1 lần sạch vào thẻ nhiệm vụ (ưu tiên <button>/<a> bao ngoài) để tránh double-click đóng panel trên React SPA
    const clickEl = (best.el.tagName === 'BUTTON' || best.el.tagName === 'A' || best.el.getAttribute?.('role') === 'button')
      ? best.el
      : (best.el.closest('button, a, [role="button"]') || best.el.querySelector('button, a, [role="button"]') || best.el);
    try { clickEl.focus && clickEl.focus(); } catch {}
    try { clickEl.click(); } catch {}

    return { status: 'selected', reward: best.reward, taskType: best.taskType, cardSig: best.cardSig };
  } catch {
    return { status: 'fallback' };
  }
}

async function startSelectedPanelTask(minEnabled, minValue, allowed = { follow: true, like: true, comment: true }, expectedTaskType = null) {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  const findContainer = () => {
    const w = window.innerWidth;
    if (w >= 850) {
      const rightPanels = Array.from(document.querySelectorAll('div, section, aside')).filter(el => {
        const r = el.getBoundingClientRect();
        return r.left >= w * 0.50 && r.width > 200 && r.height > 180 && isShown(el);
      });
      const bestRight = rightPanels.find(el => /cancel\s*task|batal|hủy|check|periksa|cek|kiểm\s*tra|add\s*screenshot|thêm\s*ảnh|instagram\.com|\b(?:start|mulai)\b|bắt\s*đầu/i.test(el.innerText || '')) || rightPanels[0];
      if (bestRight) return bestRight;
    }
    const actionRx = /(?:cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|(?:check|periksa|cek|konfirmasi|kiểm\s*tra|xác\s*nhận).*(?:follow|ikuti|like|suka|comment|komentar|theo\s*dõi|thích|bình\s*luận)|add\s*screenshot|tambahkan?\s*tangkapan\s*layar|thêm\s*ảnh\s*chụp|submit\s*proof|kirim\s*bukti|gửi\s*bằng\s*chứng|open\s+that\s+task|buka\s+tugas|mở\s*nhiệm\s*vụ|đã\s*hết\s*chỗ|vừa\s*có\s*người\s*nhận|nhiệm\s*vụ\s*tiếp\s*theo|next\s+task|(?:\b(?:start|mulai)\b|bắt\s*đầu|thực\s*hiện).*\$)/i;
    const containers = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], aside, section, div')).filter(el => {
      if (!isShown(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 150 || r.height < 90) return false;
      const txt = el.innerText || '';
      return txt.length < 3500 && actionRx.test(txt);
    });
    for (let i = containers.length - 1; i >= 0; i--) {
      if (!containers.some((other, idx) => idx !== i && containers[i].contains(other))) return containers[i];
    }
    return document.body;
  };
  const isEnabled = (el) => {
    if (!el) return false;
    if (el.disabled === true) return false;
    const ad = el.getAttribute && el.getAttribute('aria-disabled');
    if (ad === 'true') return false;
    return true;
  };
  const promoteToButton = (el) => {
    if (!el || !el.closest) return el;
    return el.closest('button, [role="button"]') || el;
  };
  const findStartButton = (preferredScope = null) => {
    const startWithPriceRx = /(?:\b(?:start|mulai|perform|execute|take)\b|bắt\s*đầu|thực\s*hiện|nhận\s*nhiệm\s*vụ)/i;
    const startExactRx = /^(?:start|mulai|perform|execute|bắt\s*đầu|thực\s*hiện|nhận\s*nhiệm\s*vụ)(?:\s+(?:task|tugas|nhiệm\s*vụ))?$/i;

    const searchIn = (root) => {
      if (!root) return null;
      // 1. Ưu tiên <button> và [role="button"] (không bị disabled)
      const realBtns = Array.from(root.querySelectorAll('button, [role="button"]')).filter(el => isShown(el) && isEnabled(el));
      const hitPrice = realBtns.find(btn => {
        const txt = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
        return txt.length <= 55 && startWithPriceRx.test(txt) && /\$/.test(txt);
      });
      if (hitPrice) return hitPrice;

      const hitExact = realBtns.find(btn => {
        const txt = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
        return txt.length <= 40 && startExactRx.test(txt);
      });
      if (hitExact) return hitExact;

      // 2. Thẻ <a> (tránh thẻ bao ngoài cả card nếu quá cao)
      const anchors = Array.from(root.querySelectorAll('a')).filter(el => {
        if (!isShown(el) || !isEnabled(el)) return false;
        const r = el.getBoundingClientRect();
        return r.height >= 24 && r.height <= 90;
      });
      const hitAnchor = anchors.find(btn => {
        const txt = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
        return (txt.length <= 55 && startWithPriceRx.test(txt) && /\$/.test(txt)) || (txt.length <= 40 && startExactRx.test(txt));
      });
      if (hitAnchor) return hitAnchor;

      // 3. Quét <div>, <span> đóng vai trò nút bấm trên PR.Social mobile SPA
      const customBtns = Array.from(root.querySelectorAll('div, span')).filter(el => {
        if (!isShown(el) || !isEnabled(el) || el.children.length > 3) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 60 || r.height < 24 || r.height > 90) return false;
        const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length > 50) return false;
        return (startWithPriceRx.test(txt) && /\$/.test(txt)) || startExactRx.test(txt);
      });
      customBtns.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
      return customBtns[0] ? promoteToButton(customBtns[0]) : null;
    };

    return (preferredScope && preferredScope !== document.body ? searchIn(preferredScope) : null) || searchIn(document);
  };
  try {
    let startBtn = null;
    let rightScope = document.body;
    for (let waitTry = 0; waitTry < 12; waitTry++) {
      const allButtons = Array.from(document.querySelectorAll('button, [role="button"], a, div, span')).filter(el => isShown(el) && (el.innerText || '').trim().length <= 65);
      if (allButtons.some(b => /open\s+that\s+task|buka\s+tugas\s+(?:itu|tersebut)|mở\s+nhiệm\s+vụ\s+(?:đó|này)/i.test(b.textContent || ''))) {
        return { status: 'has_in_progress' };
      }
      rightScope = findContainer();
      startBtn = findStartButton(rightScope);
      if (startBtn) break;
      const cdBtn = Array.from((rightScope || document).querySelectorAll('button, [role="button"]')).filter(isShown).find(el => {
        const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        return /(?:bắt\s*đầu\s*sau|start\s*in|mulai\s*(?:dalam|setelah))\s*\d+\s*(?:giây|s\b|sec|seconds|detik)/i.test(t);
      });
      if (cdBtn) {
        const cdTxt = (cdBtn.innerText || cdBtn.textContent || '').replace(/\s+/g, ' ').trim();
        const cdMatch = cdTxt.match(/(\d+)/);
        const waitMs = Math.min(((cdMatch ? parseInt(cdMatch[1], 10) : 5) * 1000) + 450, 9000);
        const endCd = Date.now() + waitMs;
        while (Date.now() < endCd) {
          await new Promise(r => setTimeout(r, 250));
          rightScope = findContainer();
          startBtn = findStartButton(rightScope);
          if (startBtn) break;
        }
        if (startBtn) break;
      }
      await new Promise(r => setTimeout(r, 250));
    }

    const panelTitle = document.querySelector('[class*="detail"] h2, [class*="detail"] h3, [role="dialog"] h2, [role="dialog"] h3');
    const titleText = ((panelTitle?.textContent || '') + ' ' + (rightScope.innerText || '')).toLowerCase();

    const isIg = __isMaxMode()
      ? (/\bmax\b|tham\s+gia\s+kênh\s+max|join\s+max/i.test(titleText) || /net=max/i.test(location.href) || !!document.querySelector('a[href*="max.ru"]'))
      : (__isTikTokMode()
          ? (/tiktok/i.test(titleText) || /net=tiktok/i.test(location.href) || !!document.querySelector('a[href*="tiktok.com"]'))
          : (/instagram/i.test(titleText) || /net=instagram/i.test(location.href) || !!document.querySelector('a[href*="instagram.com"], a[href*="www.instagram"]')));
    if (!isIg) return { status: 'skip_non_ig' };

    let taskType = expectedTaskType || 'follow';
    if (/\blike on instagram\b|open the post and like|confirm your like|check my like|suka\s+(?:di|pada)\s+instagram|buka postingan.*suka|konfirmasi suka|periksa suka|thích\s+(?:trên|ở)\s+instagram|mở\s+bài\s+viết.*thích/i.test(titleText)) taskType = 'like';
    else if (/\bcomment on instagram\b|open the post and comment|leave a comment|komentar(?:\s+khusus)?\s+(?:di|pada)\s+instagram|buka postingan.*(?:komentar|komen)|tinggalkan komentar|tempel.*komentar|bình\s+luận\s+(?:trên|ở)\s+instagram|mở\s+bài\s+viết.*bình\s+luận/i.test(titleText)) taskType = 'comment';
    else if (/\bfollow on (?:instagram|tiktok)\b|open the profile and follow|confirm your follow|check my follow|ikuti\s+(?:di|pada)\s+(?:instagram|tiktok)|buka profil.*ikuti|konfirmasi ikuti|periksa ikuti|theo\s+dõi\s+(?:trên|ở)\s+(?:instagram|tiktok)|mở\s+trang\s+cá\s+nhân.*theo\s+dõi/i.test(titleText)) taskType = 'follow';
    else if (__isTikTokMode() && (/\blike on tiktok\b|suka\s+(?:di|pada)\s+tiktok|thích\s+(?:trên|ở)\s+tiktok|mở\s+video.*thích/i.test(titleText))) taskType = 'like';

    if (allowed && allowed[taskType] === false) return { status: 'skip_follow_limited', taskType };

    const rightText = (rightScope.innerText || document.body.innerText || '').toLowerCase();
    if (/no comment texts?\s*left|every comment for this task is already taken|tidak ada teks komentar(?: yang)? tersisa|semua komentar untuk tugas ini sudah diambil|stok komentar habis|không còn nội dung bình luận|hết văn bản bình luận/i.test(rightText)) {
      return { status: 'no_slots_trap', taskType, reason: 'no_comment_texts_left' };
    }
    const ttLikesHiddenRx = /lượt thích trên tiktok của bạn đang bị ẩn|kiểm tra từng lượt thích trong mục video đã thích|your tiktok likes are hidden|tiktok likes are private|suka tiktok anda disembunyikan/i;
    if (__isTikTokMode() && ttLikesHiddenRx.test(rightText)) {
      return { status: 'tiktok_likes_hidden', taskType };
    }
    const sanitizedRight = rightText.replace(/no screenshot is needed|tidak perlu tangkapan layar|tanpa tangkapan layar|tangkapan layar tidak diperlukan|tidak butuh screenshot|tidak memerlukan screenshot|không cần ảnh chụp màn hình|không yêu cầu ảnh chụp màn hình/gi, '');
    const needsProof = /(submit proof|upload proof|upload screenshot|send screenshot|screenshot required|kirim bukti|unggah|add a screenshot|drop the screenshot|tambahkan?\s*tangkapan\s*layar|kirim\s*tangkapan\s*layar|jatuhkan\s*tangkapan\s*layar|gửi\s*bằng\s*chứng|thêm\s*ảnh\s*chụp)/i.test(sanitizedRight);

    if (!startBtn) return { status: 'none' };

    let reward = 0;
    const m = (startBtn.textContent || '').match(/\$\s*([0-9]+(?:\.[0-9]+)?)/);
    if (m) reward = parseFloat(m[1]);
    if (minEnabled && reward > 0 && reward < minValue) return { status: 'below_min' };

    const clickTarget = promoteToButton(startBtn);
    const clickedTag = (clickTarget.tagName || '').toLowerCase();
    const clickedTxt = (clickTarget.innerText || clickTarget.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const startedRx = /cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|add\s*screenshot|tambahkan?\s*tangkapan\s*layar|thêm\s*ảnh\s*chụp|submit\s*proof|kirim\s*bukti|gửi\s*bằng\s*chứng/i;

    try { clickTarget.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
    // Click đúng 1 lần sạch (giống extension gốc sw.js) để tránh double-click làm hủy/kẹt nút trên React SPA
    try { clickTarget.focus && clickTarget.focus(); } catch {}
    try { clickTarget.click(); } catch {}

    for (let i = 0; i < 16; i++) {
      await new Promise(r => setTimeout(r, 250));
      const afterText = (document.body.innerText || '').toLowerCase();
      const activeScope = findContainer();
      const scopeText = (activeScope.innerText || '').toLowerCase();
      if (afterText.includes('you have another task in progress') || /ada tugas lain yang sedang berjalan|tugas sedang berjalan|nhiệm vụ khác đang thực hiện/.test(afterText)) return { status: 'has_in_progress' };
      if (__isTikTokMode() && (ttLikesHiddenRx.test(scopeText) || ttLikesHiddenRx.test(afterText))) {
        return { status: 'tiktok_likes_hidden', taskType };
      }
      if (
        document.querySelector('a[href*="instagram.com"], a[href*="tiktok.com"], a[href*="max.ru"], a[href*="/go/"], a[href*="/out/"]') ||
        startedRx.test(scopeText) ||
        startedRx.test(afterText)
      ) {
        return { status: 'clicked', taskType, needsProof, reward };
      }
      const alertText = Array.from(document.querySelectorAll('[role="alert"], [class*="toast"], [class*="alert"], [class*="notif"]'))
        .filter(isShown).map(el => el.innerText || '').join(' ').toLowerCase();
      const takenRx = /\btaken\b|already taken|no places left|last spot|someone just took|sudah diambil|telah diambil|tidak ada (?:tempat|slot|kuota) tersisa|đã được nhận|đã hết (?:lượt|chỗ)|vừa có người nhận|suất cuối cùng/i;
      if (takenRx.test(alertText) || takenRx.test(scopeText) || takenRx.test(afterText)) {
        // Đóng sheet "Đã hết chỗ" hoặc bấm nút "Nhiệm vụ tiếp theo" nếu đang hiển thị để giải phóng màn hình
        try {
          const closeOrNext = Array.from(activeScope.querySelectorAll('button, [role="button"]')).filter(isShown).find(b => {
            const bt = (b.innerText || b.getAttribute('aria-label') || '').trim();
            return /^(?:×|✕|x|close|đóng|tutup)$/i.test(bt) || /nhiệm\s*vụ\s*tiếp\s*theo|next\s*task|tugas\s*berikutnya/i.test(bt);
          });
          if (closeOrNext) closeOrNext.click();
        } catch {}
        return { status: 'taken' };
      }
    }
    const finalBodyText = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
    const finalScopeText = (findContainer().innerText || '').replace(/\s+/g, ' ').trim();
    const hasStartedMarkers = !!document.querySelector('a[href*="instagram.com"], a[href*="tiktok.com"], a[href*="max.ru"], a[href*="/go/"], a[href*="/out/"]') ||
      startedRx.test(finalScopeText.toLowerCase()) ||
      startedRx.test(finalBodyText.toLowerCase());
    if (__isTikTokMode() && (ttLikesHiddenRx.test(finalScopeText.toLowerCase()) || ttLikesHiddenRx.test(finalBodyText.toLowerCase()))) {
      return { status: 'tiktok_likes_hidden', taskType };
    }
    if (!hasStartedMarkers) {
      // Giống bản v4.8 ổn định: vẫn trả 'clicked' để Kotlin dò link/fallback thay vì bỏ thẻ sớm bằng not_started
      return {
        status: 'clicked',
        taskType,
        needsProof,
        reward,
        unconfirmedStart: true,
        debug: `<${clickedTag}> "${clickedTxt}" | scope: "${finalScopeText.slice(0, 90)}"`
      };
    }
    return { status: 'clicked', taskType, needsProof, reward };
  } catch (e) {
    return { status: 'error', message: e.message };
  }
}

function getCommentTemplateText() {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
  };
  const findContainer = () => {
    const actionRx = /(?:cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|(?:check|periksa|cek|konfirmasi|kiểm\s*tra|xác\s*nhận).*(?:follow|ikuti|like|suka|comment|komentar|theo\s*dõi|thích|bình\s*luận)|add\s*screenshot|tambahkan?\s*tangkapan\s*layar|thêm\s*ảnh\s*chụp)/i;
    const containers = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], aside, section, div')).filter(el => {
      if (!isShown(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 160 && r.height >= 100 && (el.innerText || '').length < 3500 && actionRx.test(el.innerText || '') && el.querySelectorAll('button, [role="button"], a').length >= 1;
    });
    for (let i = containers.length - 1; i >= 0; i--) {
      if (!containers.some((other, idx) => idx !== i && containers[i].contains(other))) return containers[i];
    }
    return document.body;
  };
  try {
    const scope = findContainer();
    const copyBtns = Array.from(scope.querySelectorAll('button, [role="button"], span'))
      .filter(b => {
        if (b.closest('header, nav')) return false;
        const lbl = b.getAttribute('aria-label') || b.innerText || '';
        if (/copy|salin|sao\s*chép/i.test(lbl)) return true;
        return !!b.querySelector('svg') && (b.innerText || '').trim().length === 0;
      });
    for (const btn of copyBtns) {
      const container = btn.closest('div, p');
      if (container) {
        const clone = container.cloneNode(true);
        clone.querySelectorAll('button, svg, [role="button"]').forEach(el => el.remove());
        const txt = (clone.innerText || '').trim();
        if (
          txt.length >= 2 &&
          txt.length <= 400 &&
          !/instagram\.co/i.test(txt) &&
          !/^(?:hủy\s*nhiệm\s*vụ|cancel\s*task|liên\s*kết\s*không\s*hoạt\s*động|broken\s*link|kiểm\s*tra|check)/i.test(txt)
        ) return txt;
      }
    }
    const igLinkEl = scope.querySelector('a[href*="instagram.com"], input[value*="instagram.com"], [class*="link"]');
    if (igLinkEl) {
      let cur = igLinkEl.parentElement;
      for (let l = 0; l < 3 && cur; l++) {
        const prev = cur.previousElementSibling;
        if (prev) {
          const txt = (prev.innerText || '').trim();
          if (txt && txt.length >= 2 && txt.length <= 400 && !/open the post|add a screenshot|rewards?|places? left|buka postingan|tambahkan tangkapan layar|hadiah|imbalan|tersisa|salin komentar|mở bài viết|thêm ảnh chụp|phần thưởng|còn lại|sao chép/i.test(txt)) {
            return txt;
          }
        }
        cur = cur.parentElement;
      }
    }
    const codeBlocks = Array.from(scope.querySelectorAll('code, pre, blockquote, [class*="comment"], [class*="text-copy"]'));
    for (const b of codeBlocks) {
      const txt = (b.innerText || '').trim();
      if (txt.length >= 2 && txt.length <= 400 && !/instagram\.com/i.test(txt)) return txt;
    }
    return null;
  } catch {
    return null;
  }
}

if (!window.__prFileInputHooked) {
  window.__prFileInputHooked = true;
  window.__prPendingProofFile = null;
  window.__prProofIntercepted = false;
  window.__prLastFileInput = null;
  try {
    const origCreateEl = document.createElement.bind(document);
    document.createElement = function(tagName, options) {
      const el = origCreateEl(tagName, options);
      if (typeof tagName === 'string' && tagName.toLowerCase() === 'input') {
        setTimeout(() => {
          try { if ((el.type || '').toLowerCase() === 'file') window.__prLastFileInput = el; } catch {}
        }, 0);
      }
      return el;
    };
  } catch {}
  try {
    const origInputClick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function() {
      try {
        const isFile = (this.type || '').toLowerCase() === 'file' || (this.getAttribute && (this.getAttribute('type') || '').toLowerCase() === 'file');
        if (isFile) {
          window.__prLastFileInput = this;
          const pendingFile = window.__prPendingProofFile;
          if (pendingFile) {
            const dt = new DataTransfer();
            dt.items.add(pendingFile);
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files')?.set;
            if (setter) setter.call(this, dt.files);
            else this.files = dt.files;
            this.dispatchEvent(new Event('input', { bubbles: true }));
            this.dispatchEvent(new Event('change', { bubbles: true }));
            window.__prProofIntercepted = true;
            window.__prPendingProofFile = null;
            return;
          }
        }
      } catch {}
      return origInputClick.apply(this, arguments);
    };
  } catch {}
}

async function uploadScreenshotToPrSocial(dataUrl) {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
  };
  try {
    if (!dataUrl) return { ok: false, reason: 'empty_data_url' };
    const commaIdx = String(dataUrl).indexOf(',');
    const meta = commaIdx >= 0 ? String(dataUrl).slice(0, commaIdx) : '';
    const b64 = commaIdx >= 0 ? String(dataUrl).slice(commaIdx + 1) : String(dataUrl);
    const mimeMatch = meta.match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime });
    const file = new File([blob], `proof_${Date.now()}.jpg`, { type: mime });

    window.__prPendingProofFile = file;
    window.__prProofIntercepted = false;

    const activeScope = typeof findActiveTaskScope === 'function' ? findActiveTaskScope() : document;
    const allFileInputs = Array.from(activeScope.querySelectorAll('input[type="file"]'))
      .concat(Array.from(document.querySelectorAll('input[type="file"]')));
    const uniqueInputs = Array.from(new Set(allFileInputs));
    uniqueInputs.sort((a, b) => (/image/i.test(b.getAttribute('accept') || '') ? 1 : 0) - (/image/i.test(a.getAttribute('accept') || '') ? 1 : 0));

    let attached = false;
    const filesSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files')?.set;
    for (const fi of uniqueInputs.slice(0, 2)) {
      try {
        const dt = new DataTransfer();
        dt.items.add(file);
        if (filesSetter) filesSetter.call(fi, dt.files);
        else fi.files = dt.files;
        fi.dispatchEvent(new Event('input', { bubbles: true }));
        fi.dispatchEvent(new Event('change', { bubbles: true }));
        attached = true;
      } catch {}
    }

    // PR.Social creates/clicks a detached <input type="file"> when clicking the orange "Thêm ảnh chụp màn hình" button.
    // Our HTMLInputElement.prototype.click hook above intercepts it directly with React's onChange listener attached.
    let addShotRect = null;
    if (uniqueInputs.length === 0) {
      const addShotRx = /thêm\s*ảnh\s*chụp(?:\s*màn\s*hình)?|add\s*(?:a\s*)?screenshot|tambahkan?\s*tangkapan\s*layar/i;
      const badContainerRx = /thấy\s*rõ|toàn\s*màn\s*hình|không\s*cắt|giả\s*mạo/i;
      const candidates = Array.from(document.querySelectorAll('button, [role="button"], label, a'))
        .filter(el => {
          if (!isShown(el)) return false;
          const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
          return t.length > 0 && t.length <= 42 && addShotRx.test(t) && !badContainerRx.test(t);
        });
      // Prefer real <button>, then lowest on screen (orange CTA button at bottom of panel)
      candidates.sort((a, b) => {
        const aIsBtn = a.tagName === 'BUTTON' ? 1 : 0;
        const bIsBtn = b.tagName === 'BUTTON' ? 1 : 0;
        if (aIsBtn !== bIsBtn) return bIsBtn - aIsBtn;
        return b.getBoundingClientRect().top - a.getBoundingClientRect().top;
      });
      const addShotBtn = candidates[0] || null;
      if (addShotBtn) {
        try {
          addShotBtn.scrollIntoView({ behavior: 'instant', block: 'center' });
          const r = addShotBtn.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            addShotRect = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), dpr: window.devicePixelRatio || 1 };
          }
          addShotBtn.click();
          attached = true;
        } catch {}
        await new Promise(r => setTimeout(r, 450));
        // Fallback: if click() didn't trigger hooked input.click(), check last created detached file input
        if (!window.__prProofIntercepted && window.__prLastFileInput) {
          try {
            const lfi = window.__prLastFileInput;
            const dt2 = new DataTransfer();
            dt2.items.add(file);
            if (filesSetter) filesSetter.call(lfi, dt2.files);
            else lfi.files = dt2.files;
            lfi.dispatchEvent(new Event('input', { bubbles: true }));
            lfi.dispatchEvent(new Event('change', { bubbles: true }));
            window.__prProofIntercepted = true;
            window.__prPendingProofFile = null;
          } catch {}
        }
      }
    }

    const dropZone = Array.from(activeScope.querySelectorAll('div, section, label, button'))
      .find(el => /drop the screenshot|click to choose|paste it|jatuhkan\s*tangkapan\s*layar|klik untuk memilih|tempel di sini|seret.*lepas|thả\s*ảnh\s*chụp|nhấp\s*để\s*chọn|dán\s*vào|thêm\s*ảnh\s*chụp\s*màn\s*hình|add\s*screenshot/i.test((el.innerText || '')));
    if (dropZone && uniqueInputs.length > 0) {
      try {
        const dtDrop = new DataTransfer();
        dtDrop.items.add(file);
        ['dragenter', 'dragover', 'drop'].forEach(evName => {
          try { dropZone.dispatchEvent(new DragEvent(evName, { bubbles: true, cancelable: true, dataTransfer: dtDrop })); } catch {}
        });
        dropZone.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dtDrop }));
        attached = true;
      } catch {}
    }
    if (!attached) return { ok: false, reason: 'dropzone_not_found|inputs=' + uniqueInputs.length };

    // PR.Social shows a short countdown ("Gửi sau 2 giây") before enabling "Gửi để duyệt"
    for (let i = 0; i < 80; i++) {
      await new Promise(r => setTimeout(r, 250));
      const scope = typeof findActiveTaskScope === 'function' ? findActiveTaskScope() : document;
      const realBtns = Array.from(scope.querySelectorAll('button, [role="button"], a')).filter(el =>
        isShown(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && (el.innerText || '').replace(/\s+/g, ' ').trim().length <= 55
      );
      const submitRx = /gửi\s*để\s*duyệt|submit\s*for\s*review|kirim\s*untuk\s*ditinjau|submit\s*proof|kirim\s*bukti|gửi\s*bằng\s*chứng|check|confirm|periksa|konfirmasi|kiểm\s*tra|xác\s*nhận/i;
      const excludeRx = /cancel|batal|hủy|thêm\s*ảnh\s*chụp|add\s*screenshot|đổi|change|đang\s*gửi|uploading|sending|gửi\s*sau|submit\s*in|send\s*in/i;
      const submitBtn = realBtns.find(b => {
        const txt = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
        return txt.length > 0 && submitRx.test(txt) && !excludeRx.test(txt);
      });
      if (submitBtn) {
        try { submitBtn.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
        submitBtn.click();
        await new Promise(r => setTimeout(r, 350));
        return { ok: true, status: 'submitted', hooked: window.__prProofIntercepted ? 1 : 0 };
      }
    }
    const dbgScope = typeof findActiveTaskScope === 'function' ? findActiveTaskScope() : document;
    const dbgBtns = Array.from(dbgScope.querySelectorAll('button, [role="button"]'))
      .filter(isShown)
      .map(b => (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(t => t && t.length <= 40)
      .slice(0, 6);
    return {
      ok: true,
      status: 'uploaded',
      addShotX: addShotRect ? addShotRect.x : -1,
      addShotY: addShotRect ? addShotRect.y : -1,
      addShotDpr: addShotRect ? addShotRect.dpr : 1,
      debug: 'inputs=' + uniqueInputs.length + '|hook=' + (window.__prProofIntercepted ? 1 : 0) + '|lastFi=' + (window.__prLastFileInput ? 1 : 0) + '|btns=' + dbgBtns.join(',')
    };
  } catch (e) {
    return { ok: false, reason: e.message };
  } finally {
    window.__prPendingProofFile = null;
  }
}


async function waitForProofSubmitButton(maxWaitMs = 20000) {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
  };
  const steps = Math.max(1, Math.ceil((maxWaitMs || 20000) / 250));
  const submitRx = /gửi\s*để\s*duyệt|submit\s*for\s*review|kirim\s*untuk\s*ditinjau|submit\s*proof|kirim\s*bukti|gửi\s*bằng\s*chứng|check|confirm|periksa|konfirmasi|kiểm\s*tra|xác\s*nhận/i;
  const excludeRx = /cancel|batal|hủy|thêm\s*ảnh\s*chụp|add\s*screenshot|đổi|change|đang\s*gửi|uploading|sending|gửi\s*sau|submit\s*in|send\s*in/i;
  for (let i = 0; i < steps; i++) {
    await new Promise(r => setTimeout(r, 250));
    const scope = typeof findActiveTaskScope === 'function' ? findActiveTaskScope() : document;
    const realBtns = Array.from(scope.querySelectorAll('button, [role="button"], a')).filter(el =>
      isShown(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && (el.innerText || '').replace(/\s+/g, ' ').trim().length <= 55
    );
    const submitBtn = realBtns.find(b => {
      const txt = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
      return txt.length > 0 && submitRx.test(txt) && !excludeRx.test(txt);
    });
    if (submitBtn) {
      try { submitBtn.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
      submitBtn.click();
      await new Promise(r => setTimeout(r, 350));
      return { ok: true, status: 'submitted' };
    }
  }
  const dbgScope = typeof findActiveTaskScope === 'function' ? findActiveTaskScope() : document;
  const dbgBtns = Array.from(dbgScope.querySelectorAll('button, [role="button"]'))
    .filter(isShown)
    .map(b => (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(t => t && t.length <= 40)
    .slice(0, 6);
  return { ok: true, status: 'uploaded', debug: 'wait_timeout|btns=' + dbgBtns.join(',') };
}

if (!window.__prOpenHooked) {
  window.__prOpenHooked = true;
  window.__prLastOpenedUrl = '';
  window.__prCapturedLinks = [];
  const pushCaptured = (raw) => {
    try {
      if (typeof raw !== 'string') return;
      const u = raw.trim();
      if (!u || /^javascript:|^#/i.test(u)) return;
      window.__prLastOpenedUrl = u;
      if (!window.__prCapturedLinks.includes(u)) {
        window.__prCapturedLinks.push(u);
        if (window.__prCapturedLinks.length > 20) window.__prCapturedLinks.shift();
      }
    } catch {}
  };
  const origOpen = window.open;
  window.open = function(url, target, features) {
    pushCaptured(url);
    return origOpen ? origOpen.apply(this, arguments) : null;
  };
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      const origWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = function(text) {
        try {
          if (typeof text === 'string' && /instagram\.com|instagr\.am|tiktok\.com|max\.ru/i.test(text)) pushCaptured(text);
        } catch {}
        return origWriteText(text);
      };
    }
  } catch {}
  const origAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function() {
    try {
      const h = this.href || this.getAttribute('href') || '';
      if (/instagram\.com|instagr\.am|tiktok\.com|max\.ru|\/go\/|\/out\/|\/redirect/i.test(h)) pushCaptured(h);
    } catch {}
    return origAnchorClick.apply(this, arguments);
  };
  document.addEventListener('click', (e) => {
    try {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (a) {
        const h = a.href || a.getAttribute('href') || '';
        if (/instagram\.com|instagr\.am|tiktok\.com|max\.ru|\/go\/|\/out\/|\/redirect/i.test(h)) pushCaptured(h);
      }
    } catch {}
  }, true);
}

function clearCapturedPrUrl() {
  window.__prLastOpenedUrl = '';
  window.__prCapturedLinks = [];
  return true;
}

async function openAndCancelInProgressTask() {
  try {
    const isShown = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
    };
    const openBtn = Array.from(document.querySelectorAll('button, [role="button"], a, div, span')).find(b => {
      if (!isShown(b)) return false;
      const t = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
      return t.length <= 65 && /open\s+that\s+task|buka\s+tugas\s+(?:itu|tersebut)|mở\s+nhiệm\s+vụ\s+(?:đó|này)/i.test(t);
    });
    if (openBtn) {
      try { openBtn.click(); } catch {}
      await new Promise(r => setTimeout(r, 900));
    }
    return await cancelCurrentTask();
  } catch (e) {
    return { status: 'error', message: e.message };
  }
}

function getPrTaskDebugSnapshot() {
  try {
    const btns = Array.from(document.querySelectorAll('button, [role="button"], a'))
      .filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
      })
      .map(el => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(t => t.length > 0 && t.length <= 45)
      .slice(0, 12);
    const links = Array.from(document.querySelectorAll('a[href]'))
      .map(a => a.getAttribute('href') || '')
      .filter(h => h && !h.startsWith('#') && !h.startsWith('/tasks'))
      .slice(0, 8);
    return JSON.stringify({ url: location.href, btns, links });
  } catch (e) {
    return String(e.message || e);
  }
}
function copyPrTaskLinkFallback() {
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
  };
  try {
    const taskScope = findActiveTaskScope();
    const linkRow = Array.from(taskScope.querySelectorAll('div, section, p, span, input')).find(el => {
      if (!isShown(el)) return false;
      const t = (el.value || el.innerText || '').replace(/\s+/g, ' ').trim();
      if (__isMaxMode()) return /^(?:https?:\/\/)?(?:www\.|web\.)?max\.ru/i.test(t) && t.length <= 160;
      return (__isTikTokMode() ? /^(?:https?:\/\/)?(?:www\.|vm\.|vt\.|m\.)?tiktok\.com/i : /^(?:https?:\/\/)?(?:www\.)?instagram\.co/i).test(t) && t.length <= 120;
    });
    if (linkRow) {
      const parentBox = linkRow.parentElement || linkRow;
      const btns = Array.from(parentBox.querySelectorAll('button, [role="button"], svg')).filter(isShown);
      for (const b of btns) {
        const target = b.closest('button, [role="button"]') || b;
        for (const attr of ['data-clipboard-text', 'data-url', 'data-link', 'data-href']) {
          const v = target.getAttribute?.(attr) || '';
          if (__isMaxMode() ? /max\.ru/i.test(v) : (__isTikTokMode() ? /tiktok\.com/i.test(v) : /instagram\.com|instagr\.am/i.test(v))) {
            window.__prLastOpenedUrl = v.trim();
            return v.trim();
          }
        }
        try { target.click(); } catch {}
      }
      return window.__prLastOpenedUrl || 'clicked_copy';
    }
    return 'not_found';
  } catch {
    return 'not_found';
  }
}

function getInstagramLink() {
  try {
    const collectAllNodes = (root = document) => {
      const out = [];
      const walk = (node) => {
        if (!node) return;
        if (node.nodeType === 1) out.push(node);
        if (node.shadowRoot) walk(node.shadowRoot);
        const kids = node.children || node.childNodes || [];
        for (let i = 0; i < kids.length; i++) walk(kids[i]);
      };
      walk(root);
      return out;
    };
    const isShown = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
    };
    const isValidTargetHref = (href) => {
      if (!href || typeof href !== 'string') return false;
      try {
        const trimmed = href.trim();
        const u = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed);
        const host = u.hostname.toLowerCase();
        if (__isMaxMode()) {
          if (!/(?:^|\.)max\.ru$/i.test(host)) return false;
          const segs = u.pathname.split('/').filter(Boolean);
          if (segs.length === 0) return false;
          const first = segs[0].toLowerCase();
          if (['login', 'auth', 'signin', 'legal', 'about', 'privacy', 'terms', 'support'].includes(first)) return false;
          return true;
        }
        if (__isTikTokMode()) {
          if (!/(?:^|\.)tiktok\.com$/i.test(host)) return false;
          const segs = u.pathname.split('/').filter(Boolean);
          if (segs.length === 0) return false;
          const first = segs[0].toLowerCase();
          if (['login', 'signup', 'explore', 'legal', 'about', 'privacy', 'terms', 'feedback', 'messages', 'upload'].includes(first)) return false;
          return true;
        }
        if (!/(?:^|\.)instagram\.com$/i.test(host)) return false;
        const segs = u.pathname.split('/').filter(Boolean);
        if (segs.length === 0) return false;
        const first = segs[0].toLowerCase();
        if (['accounts', 'explore', 'direct', 'legal', 'about', 'privacy', 'terms', 'developer', 'reel_audio', 'tags'].includes(first)) return false;
        if (['p', 'reel', 'reels', 'tv'].includes(first) && segs.length < 2) return false;
        return true;
      } catch {
        return false;
      }
    };

    if (window.__prLastOpenedUrl && isValidTargetHref(window.__prLastOpenedUrl)) {
      return window.__prLastOpenedUrl;
    }
    if (Array.isArray(window.__prCapturedLinks)) {
      for (let i = window.__prCapturedLinks.length - 1; i >= 0; i--) {
        const cand = window.__prCapturedLinks[i];
        if (isValidTargetHref(cand)) return cand;
      }
    }

    const findTaskScope = () => {
      const actionRx = /(?:cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|(?:check|periksa|cek|konfirmasi|kiểm\s*tra|xác\s*nhận).*(?:follow|ikuti|like|suka|comment|komentar|theo\s*dõi|thích|bình\s*luận)|add\s*screenshot|tambahkan?\s*tangkapan\s*layar|thêm\s*ảnh\s*chụp)/i;
      const containers = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], aside, section, div')).filter(el => {
        if (!isShown(el)) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 160 && r.height >= 100 && (el.innerText || '').length < 3500 && actionRx.test(el.innerText || '');
      });
      for (let i = containers.length - 1; i >= 0; i--) {
        if (!containers.some((other, idx) => idx !== i && containers[i].contains(other))) return containers[i];
      }
      return document.body;
    };

    const taskScope = findTaskScope();
    const scopeNodes = collectAllNodes(taskScope);
    const allNodes = taskScope === document.body ? scopeNodes : collectAllNodes(document);

    // 1. Check explicit attributes, hrefs, inputs, and React props on taskScope first
    for (const el of allNodes) {
      const href = el.href || el.getAttribute?.('href') || '';
      if (isValidTargetHref(href)) return href;
      if (el.attributes) {
        for (let i = 0; i < el.attributes.length; i++) {
          const val = el.attributes[i].value || '';
          const mAttr = val.match(__targetUrlRx());
          if (mAttr && isValidTargetHref(mAttr[0])) return mAttr[0];
          const mRel = val.match(/instagram\.com\/([a-zA-Z0-9._]{2,30}|(?:p|reel|reels|tv)\/[a-zA-Z0-9_-]+)/i);
          if (mRel) {
            const full = 'https://www.' + mRel[0];
            if (isValidTargetHref(full)) return full;
          }
        }
      }
      if (typeof el.value === 'string' && (__isMaxMode() ? /max\.ru\//i.test(el.value) : (__isTikTokMode() ? /tiktok\.com\//i.test(el.value) : /instagram\.com\//i.test(el.value)))) {
        const mVal = el.value.match(__targetUrlRx());
        if (mVal && isValidTargetHref(mVal[0])) return mVal[0];
      }
    }

    // 2. Inspect React fiber/props inside taskScope for hidden URL/link fields
    for (const el of scopeNodes) {
      try {
        const keys = Object.keys(el);
        for (const k of keys) {
          if (k.startsWith('__reactProps$') || k.startsWith('__reactFiber$')) {
            const seen = new Set();
            const scanObj = (obj, depth) => {
              if (!obj || depth > 4 || typeof obj !== 'object' || seen.has(obj)) return null;
              seen.add(obj);
              for (const prop of Object.keys(obj)) {
                if (prop === 'children' || prop === 'stateNode' || prop === 'return' || prop === 'alternate') continue;
                const v = obj[prop];
                if (typeof v === 'string') {
                  const m = v.match(__targetUrlRx());
                  if (m && isValidTargetHref(m[0])) return m[0];
                } else if (v && typeof v === 'object') {
                  const sub = scanObj(v, depth + 1);
                  if (sub) return sub;
                }
              }
              return null;
            };
            const foundPropUrl = scanObj(el[k], 0);
            if (foundPropUrl) return foundPropUrl;
          }
        }
      } catch {}
    }

    // 3. Check visible text URLs
    const scopeText = taskScope.innerText || document.body.innerText || '';
    const match = scopeText.match(__targetUrlRx());
    if (match && isValidTargetHref(match[0])) return match[0];

    for (const el of scopeNodes) {
      const txt = el.textContent?.trim() || '';
      if ((__isMaxMode() ? /^(?:www\.|web\.)?max\.ru\/[^\s]+/i : (__isTikTokMode() ? /^(?:www\.|vm\.|vt\.|m\.)?tiktok\.com\/[^\s]+/i : /^(?:www\.)?instagram\.com\/[^\s]+/i)).test(txt) && !txt.includes('...')) {
        const candidate = 'https://' + txt.split(/\s/)[0];
        if (isValidTargetHref(candidate)) return candidate;
      }
      if (/(?:instagram\.co|tiktok\.com|max\.ru)/i.test(txt) && txt.includes('...')) {
        const parent = el.closest('div, li, section') || el.parentElement;
        const attrs = ['data-url', 'data-href', 'data-link', 'data-clipboard-text', 'title', 'aria-label'];
        for (const host of [el, parent].filter(Boolean)) {
          for (const attr of attrs) {
            const av = host.getAttribute?.(attr) || '';
            const mA = av.match(__targetUrlRx());
            if (mA && isValidTargetHref(mA[0])) return mA[0];
          }
        }
        return 'pr_open_btn';
      }
    }

    // 4. Extract @username inside the active task panel (not top header/nav)
    if (taskScope !== document.body && !__isMaxMode()) {
      const isTtLikePanel = __isTikTokMode() && /\blike on tiktok\b|thích\s+trên\s+tiktok|lượt\s+thích\s+trên\s+tiktok|mở\s+video/i.test(scopeText);
      if (!isTtLikePanel) {
        const atMatches = scopeText.match(/@([a-zA-Z0-9._]{2,30})/g) || [];
        for (const rawAt of atMatches) {
          const uname = rawAt.slice(1).replace(/\.+$/, '');
          if (uname && !['instagram', 'tiktok', 'prsocial', 'pr_social'].includes(uname.toLowerCase())) {
            return __isTikTokMode() ? `https://www.tiktok.com/@${uname}` : `https://www.instagram.com/${uname}/`;
          }
        }
      }
    }

    // 5. Check redirect anchors inside taskScope (never header/nav)
    const redirectEl = scopeNodes.find(el => {
      if (!isShown(el) || el.closest('header, nav')) return false;
      const href = el.href || el.getAttribute?.('href') || '';
      if (!href || /pr\.social\/tasks|^#|^javascript:/i.test(href)) return false;
      return /\/(?:go|out|redirect|external|visit|link)\b/i.test(href) || el.getAttribute?.('target') === '_blank';
    });
    if (redirectEl) return redirectEl.href || redirectEl.getAttribute('href');

    // 6. Explicit "Open Instagram / Open post / Open profile" button inside taskScope (NEVER bare "Instagram" network dropdown!)
    const openBtns = scopeNodes.filter(el => isShown(el) && !el.closest('header, nav') && (el.innerText || '').trim().length > 0 && (el.innerText || '').trim().length <= 65);
    const openAction = openBtns.find(b => {
      if (b.getAttribute?.('data-go') === 'nets' || b.getAttribute?.('data-go') === 'types') return false;
      const t = (b.innerText || '').replace(/\s+/g, ' ').trim();
      if (/open\s+that\s+task|buka\s+tugas\s+(?:itu|tersebut)|mở\s+nhiệm\s+vụ\s+(?:đó|này)|cancel|batal|hủy|check|periksa|kiểm\s*tra|screenshot|ảnh/i.test(t)) return false;
      const goAttr = (b.getAttribute?.('data-go') || b.getAttribute?.('aria-label') || '').toLowerCase();
      if (/^(?:open|go|visit|link|external|url)$/.test(goAttr)) return true;
      return /(?:\b(?:open|go\s*to|visit|view)\b|mở|đi\s*tới|truy\s*cập|xem).*(?:instagram|post|profile|link|task|bài\s*viết|trang\s*cá\s*nhân|liên\s*kết)/i.test(t)
        || /^(?:open|mở|đi\s*tới)$/i.test(t);
    });
    if (openAction) return 'pr_open_btn';

    if (taskScope !== document.body) {
      const anyTaskBtn = openBtns.find(b => {
        const tag = (b.tagName || '').toUpperCase();
        if (tag !== 'BUTTON' && tag !== 'A' && b.getAttribute?.('role') !== 'button') return false;
        const t = (b.innerText || '').replace(/\s+/g, ' ').trim();
        if (t.length < 2 || t.length > 45) return false;
        return !/cancel|batal|hủy|check|periksa|kiểm\s*tra|screenshot|ảnh|copy|sao\s*chép|skip|bỏ\s*qua|filter|lọc/i.test(t);
      });
      if (anyTaskBtn) return 'pr_open_btn';
    }

    return null;
  } catch {
    return null;
  }
}

function checkNeedsProof() {
  try {
    if (document.querySelector('input[type="file"]')) return true;
    const rawLower = (document.body.innerText || '').toLowerCase();
    const sanitized = rawLower.replace(/no screenshot is needed|tidak perlu tangkapan layar|tanpa tangkapan layar|tangkapan layar tidak diperlukan|tidak butuh screenshot|tidak memerlukan screenshot|không cần ảnh chụp màn hình|không yêu cầu ảnh chụp màn hình/gi, '');
    const indicators = [
      'submit proof', 'upload proof', 'upload screenshot', 'send screenshot',
      'attach screenshot', 'screenshot required', 'send proof', 'kirim bukti', 'lampirkan',
      'add a screenshot', 'add screenshot', 'drop the screenshot', 'click to choose',
      'tambahkan tangkapan layar', 'tambah tangkapan layar', 'unggah tangkapan layar',
      'kirim tangkapan layar', 'jatuhkan tangkapan layar', 'klik untuk memilih', 'unggah bukti',
      'gửi bằng chứng', 'thêm ảnh chụp', 'tải lên ảnh chụp', 'thả ảnh chụp',
    ];
    return indicators.some(ind => sanitized.includes(ind));
  } catch {
    return false;
  }
}

function clickPrOpenActionButton() {
  const collectAllNodes = (root = document) => {
    const out = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 1) out.push(node);
      if (node.shadowRoot) walk(node.shadowRoot);
      const kids = node.children || node.childNodes || [];
      for (let i = 0; i < kids.length; i++) walk(kids[i]);
    };
    walk(root);
    return out;
  };
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
  };
  const fireClick = (el) => {
    if (!el) return;
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(ev => {
      try { el.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true })); } catch {}
    });
    try { el.click(); } catch {}
  };
  try {
    const actionRx = /(?:cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|(?:check|periksa|cek|konfirmasi|kiểm\s*tra|xác\s*nhận).*(?:follow|ikuti|like|suka|comment|komentar|theo\s*dõi|thích|bình\s*luận)|add\s*screenshot|tambahkan?\s*tangkapan\s*layar|thêm\s*ảnh\s*chụp)/i;
    const containers = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], aside, section, div')).filter(el => {
      if (!isShown(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 160 && r.height >= 100 && (el.innerText || '').length < 3500 && actionRx.test(el.innerText || '');
    });
    let taskScope = document.body;
    for (let i = containers.length - 1; i >= 0; i--) {
      if (!containers.some((other, idx) => idx !== i && containers[i].contains(other))) {
        taskScope = containers[i];
        break;
      }
    }

    const allNodes = collectAllNodes(taskScope);
    const redirectEl = allNodes.find(el => {
      if (!isShown(el) || el.closest('header, nav')) return false;
      const href = el.href || el.getAttribute?.('href') || '';
      if (!href || /pr\.social\/tasks|^#|^javascript:/i.test(href)) return false;
      return /\/(?:go|out|redirect|external|visit|link)\b/i.test(href) || el.getAttribute?.('target') === '_blank';
    });
    if (redirectEl) {
      fireClick(redirectEl);
      return 'clicked';
    }
    const openBtns = allNodes.filter(el => isShown(el) && !el.closest('header, nav') && (el.innerText || '').trim().length > 0 && (el.innerText || '').trim().length <= 65);
    const openAction = openBtns.find(b => {
      if (b.getAttribute?.('data-go') === 'nets' || b.getAttribute?.('data-go') === 'types') return false;
      const t = (b.innerText || '').replace(/\s+/g, ' ').trim();
      if (/open\s+that\s+task|buka\s+tugas\s+(?:itu|tersebut)|mở\s+nhiệm\s+vụ\s+(?:đó|này)|cancel|batal|hủy|check|periksa|kiểm\s*tra|screenshot|ảnh/i.test(t)) return false;
      const goAttr = (b.getAttribute?.('data-go') || b.getAttribute?.('aria-label') || '').toLowerCase();
      if (/^(?:open|go|visit|link|external|url)$/.test(goAttr)) return true;
      return /(?:\b(?:open|go\s*to|visit|view)\b|mở|đi\s*tới|truy\s*cập|xem).*(?:instagram|post|profile|link|task|bài\s*viết|trang\s*cá\s*nhân|liên\s*kết)/i.test(t)
        || /^(?:open|mở|đi\s*tới)$/i.test(t);
    });
    if (openAction) {
      fireClick(openAction);
      return 'clicked';
    }
    return 'not_found';
  } catch {
    return 'not_found';
  }
}

function dismissDonePanel() {
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none' && window.getComputedStyle(el).visibility !== 'hidden';
  };
  try {
    const btns = Array.from(document.querySelectorAll('button, [role="button"], a')).filter(isShown);
    const nextBtn = btns.find(b => /^(?:nhiệm\s*vụ\s*tiếp\s*theo|next\s*task|tugas\s*berikutnya)/i.test((b.innerText || b.textContent || '').replace(/[→➜>]/g, '').trim()));
    if (nextBtn) {
      try { nextBtn.click(); } catch {}
      return 'clicked_next';
    }
    const closeBtn = btns.find(b => {
      const t = (b.innerText || b.textContent || '').trim();
      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
      return t === '×' || t === '✕' || /^(close|đóng|tutup)$/.test(aria);
    });
    if (closeBtn) {
      try { closeBtn.click(); } catch {}
      return 'clicked_close';
    }
    return 'none';
  } catch {
    return 'none';
  }
}

async function cancelCurrentTask() {
  const collectAllNodes = (root = document) => {
    const out = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 1) out.push(node);
      if (node.shadowRoot) walk(node.shadowRoot);
      const kids = node.children || node.childNodes || [];
      for (let i = 0; i < kids.length; i++) walk(kids[i]);
    };
    walk(root);
    return out;
  };
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none' && window.getComputedStyle(el).visibility !== 'hidden';
  };
  const getLabel = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const findRealButtons = (root) => {
    const nodes = collectAllNodes(root);
    const primary = nodes.filter(el => isShown(el) && ['BUTTON', 'A'].includes(el.tagName) || (isShown(el) && el.getAttribute?.('role') === 'button'));
    if (primary.length > 0) return primary.filter(el => { const l = getLabel(el); return l.length > 0 && l.length <= 45; });
    return nodes.filter(el => isShown(el) && getLabel(el).length > 0 && getLabel(el).length <= 45);
  };
  try {
    try { window.confirm = () => true; } catch {}
    const cancelRx = /^(?:cancel\s*task|cancel|batal(?:kan)?\s*tugas|batal|hủy\s*nhiệm\s*vụ|hủy)$/i;
    const confirmRx = /^(?:yes(?:,?\s*cancel)?|cancel\s*yes|cancel\s*task|ok|confirm|ya(?:,?\s*batal(?:kan)?)?|batal(?:kan)?\s*(?:sekarang|tugas)|có(?:,?\s*hủy)?|đồng\s*ý|xác\s*nhận(?:\s*hủy)?|hủy\s*nhiệm\s*vụ|hủy)(?:[!.,])?$/i;

    const allBtns = findRealButtons(document);
    const cancelBtn = allBtns.find(b => cancelRx.test(getLabel(b)));
    if (cancelBtn) {
      try { cancelBtn.focus(); } catch {}
      try { cancelBtn.click(); } catch {}
      await new Promise(r => setTimeout(r, 900));
    }

    // Prefer confirmation button inside a dialog/modal, and NEVER re-click the exact same cancelBtn
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')).filter(isShown);
    let confirmBtn = null;
    for (let i = dialogs.length - 1; i >= 0; i--) {
      const dlgBtns = findRealButtons(dialogs[i]);
      confirmBtn = dlgBtns.find(b => b !== cancelBtn && confirmRx.test(getLabel(b)));
      if (confirmBtn) break;
    }
    if (!confirmBtn) {
      const allBtns2 = findRealButtons(document);
      confirmBtn = allBtns2.find(b => b !== cancelBtn && confirmRx.test(getLabel(b)));
    }
    if (confirmBtn) {
      try { confirmBtn.focus(); } catch {}
      try { confirmBtn.click(); } catch {}
      await new Promise(r => setTimeout(r, 700));
      dismissDonePanel();
      return 'cancelled';
    }
    if (cancelBtn) {
      dismissDonePanel();
      return 'clicked_once';
    }
    const dismissed = dismissDonePanel();
    return dismissed !== 'none' ? dismissed : 'cancel_btn_not_found';
  } catch (e) {
    return 'error:' + e.message;
  }
}

function findActiveTaskScope() {
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  const actionRx = /(?:cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ|liên\s*kết\s*không\s*hoạt\s*động|(?:check|periksa|cek|konfirmasi|kiểm\s*tra|xác\s*nhận).*(?:follow|ikuti|like|suka|comment|komentar|theo\s*dõi|thích|bình\s*luận|lượt\s*theo\s*dõi|lượt\s*thích)|add\s*screenshot|tambahkan?\s*tangkapan\s*layar|thêm\s*ảnh\s*chụp|gửi\s*để\s*duyệt|submit\s*for\s*review|kirim\s*untuk\s*ditinjau|tham\s*gia\s*kênh\s*max|join\s*max|max\.ru|(?:theo\s*dõi|thích|bình\s*luận)\s*trên\s*(?:instagram|tiktok))/i;
  const containers = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"], aside, section, div')).filter(el => {
    if (!isShown(el)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 160 && r.height >= 100 && (el.innerText || '').length < 3500 && actionRx.test(el.innerText || '');
  });
  for (let i = containers.length - 1; i >= 0; i--) {
    if (!containers.some((other, idx) => idx !== i && containers[i].contains(other))) return containers[i];
  }
  return document.body;
}

function clickCheckMyFollow() {
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
  };
  const fireClick = (el) => {
    if (!el) return;
    try { el.scrollIntoView({ behavior: 'instant', block: 'center' }); } catch {}
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(ev => {
      try { el.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true })); } catch {}
    });
    try { el.click(); } catch {}
  };
  try {
    const scope = findActiveTaskScope();
    const isScoped = scope && scope !== document.body;
    const lowerText = (isScoped ? (scope.innerText || '') : (document.body.innerText || '')).toLowerCase();
    const strictDoneRx = /confirmed\s+automatically|reward\s+is\s+on\s+your\s+balance|find\s+tasks\s+like\s+this|dikonfirmasi(?:\s+secara)?\s+otomatis|hadiah.*saldo|imbalan.*saldo|temukan\s+tugas\s+seperti\s+ini|xác\s*nhận\s*tự\s*động|phần\s*thưởng.*số\s*dư|tìm\s*nhiệm\s*vụ\s*tương\s*tự|đã\s*gửi\s*ảnh\s*chụp\s*màn\s*hình|đã\s*gửi\s*để\s*duyệt/;
    const scopedReviewRx = /\b(?:on\s*review|in\s*review)\b|đang\s*(?:xét\s*)?duyệt/;
    if (strictDoneRx.test(lowerText) || (isScoped && scopedReviewRx.test(lowerText))) return 'already_confirmed';

    const isExcludedText = (txt) => /cancel|close|skip|broken|batal|tutup|lewati|hủy|đóng|bỏ\s*qua|không\s*hoạt\s*động/i.test(txt);

    // 1. Ưu tiên thẻ <button>, [role="button"], <a> thực sự trong khung nhiệm vụ (tránh bấm nhầm hộp tiêu đề tĩnh "Xác nhận lượt theo dõi")
    const realBtns = Array.from(scope.querySelectorAll('button, [role="button"], a')).filter(el => {
      if (!isShown(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      return t.length > 0 && t.length <= 65 && !isExcludedText(t);
    });

    const primaryCheckRegex = /(?:gửi\s*để\s*duyệt|submit\s*for\s*review|kirim\s*untuk\s*ditinjau|kiểm\s*tra\s*(?:lượt\s*)?(?:theo\s*dõi|thích|bình\s*luận)(?:\s*của\s*tôi)?|check\s*(?:my\s*)?(?:follow|like|comment)|periksa\s*(?:ikuti|suka|komentar|komen)(?:\s*saya)?|submit\s*proof|gửi\s*bằng\s*chứng|kirim\s*bukti)/i;
    const secondaryCheckRegex = /(?:check|confirm|periksa|cek|konfirmasi|kiểm\s*tra|xác\s*nhận).*(?:follow|like|comment|ikuti|suka|komentar|komen|theo\s*dõi|thích|bình\s*luận)|^(?:confirm|check|periksa|konfirmasi|verifikasi|kiểm\s*tra|xác\s*nhận)$/i;

    let hitBtn = realBtns.find(b => primaryCheckRegex.test((b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim()))
      || realBtns.find(b => secondaryCheckRegex.test((b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim()));

    if (hitBtn) {
      fireClick(hitBtn);
      return 'clicked';
    }

    // 2. Fallback: tìm các phần tử tùy chỉnh (div/span) có kích thước giống nút bấm (chiều cao >= 34px, rộng >= 120px)
    const customBtns = Array.from(scope.querySelectorAll('div, span')).filter(el => {
      if (!isShown(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.height < 34 || r.height > 90 || r.width < 120) return false;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 60 || isExcludedText(t)) return false;
      // Loại bỏ hộp mô tả tĩnh chứa nhiều dòng ("Xác nhận lượt theo dõi\nChúng tôi tự kiểm tra...")
      if ((el.innerText || '').includes('\n')) return false;
      return primaryCheckRegex.test(t) || secondaryCheckRegex.test(t);
    });
    customBtns.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
    if (customBtns[0]) {
      const target = customBtns[0].closest('button, [role="button"], a') || customBtns[0];
      fireClick(target);
      return 'clicked';
    }

    const fallbackBtn = realBtns.find(b => {
      const cls = (b.className || '') + ' ' + (b.getAttribute('aria-label') || '');
      return /confirm|check/i.test(cls);
    });
    if (fallbackBtn) {
      fireClick(fallbackBtn);
      return 'clicked';
    }
    return 'not_found';
  } catch (e) {
    return 'error:' + e.message;
  }
}

function isCheckFinished() {
  const isShown = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && window.getComputedStyle(el).display !== 'none';
  };
  try {
    const scope = typeof findActiveTaskScope === 'function' ? findActiveTaskScope() : document.body;
    const isScoped = scope && scope !== document.body;
    const lowerText = (document.body.innerText || '').toLowerCase();
    const scopeText = isScoped ? (scope.innerText || '').toLowerCase() : '';
    const strictDoneRx = /confirmed\s+automatically|reward\s+is\s+on\s+your\s+balance|find\s+tasks\s+like\s+this|dikonfirmasi(?:\s+secara)?\s+otomatis|hadiah.*saldo|imbalan.*saldo|temukan\s+tugas\s+seperti\s+ini|xác\s*nhận\s*tự\s*động|phần\s*thưởng.*số\s*dư|đã\s*gửi\s*để\s*duyệt|đã\s*gửi\s*ảnh\s*chụp\s*màn\s*hình/;
    const scopedReviewRx = /\b(?:on\s*review|in\s*review|paid|dibayar|terbayar)\b|sedang\s*ditinjau|dalam\s*tinjauan|đang\s*(?:xét\s*)?duyệt|đã\s*thanh\s*toán/;
    if (strictDoneRx.test(lowerText) || (isScoped && scopedReviewRx.test(scopeText))) return 'confirmed';

    const allBtns = Array.from(document.querySelectorAll('button, [role="button"], a, div, span')).filter(el => isShown(el) && (el.innerText || '').trim().length <= 55);
    const checkRegex = /(check|confirm|periksa|cek|konfirmasi|kiểm\s*tra|xác\s*nhận).*(follow|like|comment|ikuti|suka|komentar|komen|theo\s*dõi|thích|bình\s*luận)|(follow|like|comment|ikuti|suka|komentar|komen|theo\s*dõi|thích|bình\s*luận).*(check|confirm|periksa|cek|konfirmasi|kiểm\s*tra|xác\s*nhận)|^(?:confirm|check|periksa|konfirmasi|verifikasi|kiểm\s*tra|xác\s*nhận)$/i;
    const cancelRegex = /^(?:cancel\s*task|batal(?:kan)?\s*tugas|hủy\s*nhiệm\s*vụ)$/i;
    const hasCheck = allBtns.some(b => checkRegex.test((b.textContent || '').trim()));
    const hasCancel = allBtns.some(b => cancelRegex.test((b.textContent || '').trim()));
    const isUploading = /đang\s*gửi\.\.\.|uploading\.\.\.|sending\.\.\.|mengirim\.\.\./i.test(lowerText);
    return (!hasCheck && !hasCancel && !isUploading) ? 'button_gone' : null;
  } catch {
    return null;
  }
}
function readPrSocialTodayBalance() {
  try {
    const headerText = (document.querySelector('header, nav')?.innerText || document.body.innerText.slice(0, 800) || '');
    const m = headerText.match(/(?:today|hari\s+ini|hôm\s+nay)\s+\$\s*([0-9]+(?:\.[0-9]+)?)/i);
    return m ? parseFloat(m[1]) : null;
  } catch {
    return null;
  }
}

/** Cek apakah muncul notifikasi/error penolakan verifikasi follow dari PR.Social */
function isCheckRejected() {
  try {
    const toastOrAlert = Array.from(document.querySelectorAll('[role="alert"], .toast, [class*="error" i], [class*="alert" i]'));
    const txt = toastOrAlert.map(el => (el.innerText || '')).join(' ').toLowerCase();
    const rejectPatterns = [
      'not confirmed',
      'did not follow',
      'not following',
      'failed to check',
      'belum follow',
      'tidak ditemukan',
      'belum dikonfirmasi',
      'tidak mengikuti',
      'gagal memeriksa',
      'belum menyukai',
      'belum komentar',
      'chưa được xác nhận',
      'chưa theo dõi',
      'chưa bình luận',
      'chưa thích',
      'không tìm thấy',
      'không hợp lệ',
      'chưa hoàn thành',
      'kiểm tra thất bại',
    ];
    const matched = rejectPatterns.find(p => txt.includes(p));
    return matched || null;
  } catch {
    return null;
  }
}

// ─── Fungsi yang dijalankan di dalam tab Instagram ────────────────────────────

/** Cek apakah halaman profil IG sudah menampilkan tombol Follow/Following atau modal limit */

function hasMyTasksLoaded() {
  try {
    const w = window.innerWidth;
    const text = (document.body.innerText || '').toLowerCase();
    if (/\b\d+\s*[-–]\s*\d+\s+(?:of|dari)\s+\d+\b/i.test(text)) return true;
    if (/no tasks?\s+(found|yet)|belum ada tugas|tidak ada tugas/i.test(text)) return true;
    return Array.from(document.querySelectorAll('button, a, div, li')).some(el => {
      const r = el.getBoundingClientRect();
      if (r.left < w * 0.18 || r.left > w * 0.65 || r.height < 36 || r.height > 160) return false;
      const t = (el.innerText || '').toLowerCase();
      return t.includes('instagram') && /\b(paid|on\s*review|in\s*progress|rejected|dibayar|terbayar|sedang\s*ditinjau|dalam\s*tinjauan|sedang\s*berjalan|dalam\s*proses|ditolak)\b/i.test(t);
    });
  } catch {
    return false;
  }
}

function getMyTasksPageSignature() {
  try {
    const w = window.innerWidth;
    const bodyTxt = document.body.innerText || '';
    const rangeMatch = bodyTxt.match(/\b\d+\s*[-–]\s*\d+\s+(?:of|dari)\s+\d+\b/i);
    const firstRow = Array.from(document.querySelectorAll('button, a, div, li')).find(el => {
      const r = el.getBoundingClientRect();
      if (r.left < w * 0.18 || r.left > w * 0.65 || r.height < 36 || r.height > 160) return false;
      const t = (el.innerText || '').toLowerCase();
      return t.includes('instagram') && /@[a-z0-9._]+/i.test(t);
    });
    const rowTxt = firstRow ? (firstRow.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    return `${rangeMatch ? rangeMatch[0] : ''}|${rowTxt}`;
  } catch {
    return '';
  }
}

function filterMyTasksInstagram() {
  try {
    const w = window.innerWidth;
    const els = Array.from(document.querySelectorAll('button, a, div[role="button"], li'));
    const igFilter = els.find(el => {
      const r = el.getBoundingClientRect();
      if (r.width < 50 || r.height < 20 || r.height > 85) return false;
      return /\binstagram\b/i.test((el.textContent || '').trim());
    });
    if (igFilter) {
      igFilter.click();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function findMyTaskMatches(targetUsernames) {
  try {
    const targetSet = new Set((targetUsernames || []).map(u => String(u).toLowerCase()));
    const w = window.innerWidth;
    const rows = Array.from(document.querySelectorAll('button, a, div, li')).filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 120 && r.height >= 36 && r.height <= 180;
    });
    const found = new Set();
    let rowCount = 0;
    for (const row of rows) {
      const txt = (row.innerText || '').toLowerCase();
      if (!txt.includes('instagram') || !/\b(follow|ikuti|like|suka|comment|komentar)\b/i.test(txt)) continue;
      const atMatches = txt.match(/@([a-z0-9._]+)/ig) || [];
      if (atMatches.length > 0) rowCount++;
      for (const token of atMatches) {
        const uname = token.slice(1).replace(/\.+$/, '').toLowerCase();
        if (targetSet.has(uname)) {
          found.add(uname);
        }
      }
    }
    return { matches: Array.from(found), rowCount };
  } catch {
    return { matches: [], rowCount: 0 };
  }
}

async function openMyTaskAndInspect(username) {
  try {
    const w = window.innerWidth;
    const target = '@' + String(username).toLowerCase();
    const rows = Array.from(document.querySelectorAll('button, a, div, li')).filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 120 && r.height >= 36 && r.height <= 180;
    });
    const row = rows.find(el => {
      const txt = (el.innerText || '').toLowerCase();
      return txt.includes('instagram') && /\b(follow|ikuti|like|suka|comment|komentar)\b/i.test(txt) && txt.includes(target);
    });
    if (!row) return null;

    row.click();

    let panelTxt = '';
    let panelEl = document.body;
    for (let i = 0; i < 10; i++) {
      await new Promise(r => setTimeout(r, 250));
      const panels = Array.from(document.querySelectorAll('div, section, aside')).filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 200 && r.height > 160;
      });
      panelEl = panels[0] || document.body;
      panelTxt = panelEl.innerText || '';
      if (panelTxt.toLowerCase().includes(target) && /\b(paid|on\s*review|in\s*progress|rejected|dibayar|terbayar|sedang\s*ditinjau|dalam\s*tinjauan|sedang\s*berjalan|dalam\s*proses|ditolak)\b/i.test(panelTxt)) {
        break;
      }
    }

    const txt = panelTxt;
    const lower = txt.toLowerCase();

    let status = 'Unknown';
    if (/\b(?:paid|dibayar|terbayar)\b/i.test(lower)) status = 'Paid';
    else if (/on\s*review|sedang\s*ditinjau|dalam\s*tinjauan/i.test(lower)) status = 'On review';
    else if (/in\s*progress|sedang\s*berjalan|dalam\s*proses/i.test(lower)) status = 'In progress';
    else if (/\b(?:rejected|ditolak)\b/i.test(lower)) status = 'Rejected';

    let igLink = null;
    const a = panelEl.querySelector('a[href*="instagram.com"]');
    if (a) igLink = a.href;
    else {
      const m = txt.match(/(?:https?:\/\/)?(?:www\.)?instagram\.com\/[a-zA-Z0-9._]+/i);
      if (m) igLink = m[0].startsWith('http') ? m[0] : 'https://' + m[0];
    }

    const hasCheckBtn = Array.from(panelEl.querySelectorAll('button, [role="button"], a'))
      .some(b => /(check|confirm|periksa|cek|konfirmasi).*(follow|like|comment|ikuti|suka|komentar|komen)|(follow|like|comment|ikuti|suka|komentar|komen).*(check|confirm|periksa|cek|konfirmasi)/i.test(b.textContent || ''));

    return { status, igLink, hasCheckBtn };
  } catch {
    return null;
  }
}

function goNextMyTasksPage() {
  try {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isEnabled = b => b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !b.classList.contains('disabled');

    // Cari kontainer pagination ("1-10 of 544" atau "1-10 dari 544") di kolom tengah
    const pagBar = Array.from(document.querySelectorAll('div, nav, footer, section')).find(el => {
      const r = el.getBoundingClientRect();
      if (r.left < w * 0.18 || r.right > w * 0.78 || r.height > 90) return false;
      const t = (el.innerText || '').trim();
      return /\b\d+\s*[-–]\s*\d+\s+(?:of|dari)\s+\d+\b/i.test(t) && el.querySelectorAll('button, a, [role="button"]').length >= 2;
    });

    const pool = pagBar
      ? Array.from(pagBar.querySelectorAll('button, a, [role="button"]'))
      : Array.from(document.querySelectorAll('button, a, [role="button"]')).filter(b => {
          const r = b.getBoundingClientRect();
          return r.left >= w * 0.18 && r.right <= w * 0.78 && r.top >= h * 0.35 && r.width >= 16 && r.width <= 64 && r.height >= 16 && r.height <= 64;
        });

    if (pool.length === 0) return false;

    const explicitNext = pool.find(b => {
      const txt = (b.innerText || b.textContent || '').trim();
      const lbl = (b.getAttribute('aria-label') || b.getAttribute('title') || '').toLowerCase();
      return txt === '>' || txt === '›' || /next|berikutnya|selanjutnya/.test(lbl);
    });
    if (explicitNext) {
      if (!isEnabled(explicitNext)) return false;
      explicitNext.click();
      return true;
    }

    // Pada baris [Prev (<), Next (>)] tanpa teks, tombol paling kanan adalah Next
    const ordered = pool.slice().sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    if (ordered.length >= 2) {
      const rightmost = ordered[ordered.length - 1];
      const lbl = (rightmost.getAttribute('aria-label') || rightmost.getAttribute('title') || '').toLowerCase();
      const txt = (rightmost.innerText || rightmost.textContent || '').trim();
      if (!/prev|sebelumnya/.test(lbl) && txt !== '<' && txt !== '‹' && isEnabled(rightmost)) {
        rightmost.click();
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}


function findRejectedMyTasks() {
  try {
    const rows = Array.from(document.querySelectorAll('button, a, div, li')).filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 120 && r.height >= 36 && r.height <= 180;
    });
    const out = [];
    const seen = new Set();
    for (const row of rows) {
      const txt = (row.innerText || '').toLowerCase();
      if (!txt.includes('instagram')) continue;
      if (!/\b(follow|ikuti|like|suka|comment|komentar|theo\s*dõi|thích|bình\s*luận)\b/i.test(txt)) continue;
      if (!/\b(rejected|ditolak|bị\s*từ\s*chối|unfollow)\b/i.test(txt)) continue;
      const atMatches = txt.match(/@([a-z0-9._]+)/ig) || [];
      for (const token of atMatches) {
        const uname = token.slice(1).replace(/\.+$/, '').toLowerCase();
        if (uname && !seen.has(uname)) {
          seen.add(uname);
          out.push({ username: uname });
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}


async function openMyTasksAndClickCheck() {
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  try {
    if (typeof checkAndOpenExistingTask === 'function') {
      checkAndOpenExistingTask();
      await new Promise(r => setTimeout(r, 900));
    }
    const allEls = Array.from(document.querySelectorAll('button, [role="button"], a, div, span')).filter(isShown);
    const activeRow = allEls.find(el => /(?:đang\s*làm|in\s*progress|sedang\s*berjalan|chờ\s*duyệt)/i.test((el.innerText || '').trim()) && (el.innerText || '').trim().length <= 80);
    if (activeRow) {
      try { activeRow.click(); } catch {}
      await new Promise(r => setTimeout(r, 800));
    }
    return typeof clickCheckMyFollow === 'function' ? clickCheckMyFollow() : 'no_check_fn';
  } catch (e) {
    return 'error:' + e.message;
  }
}

function detectTaskTypeSmart(rawText) {
  const t = (rawText || '').toLowerCase();
  if (/(?:bình\s*luận|comment|komentar|komen|reply|trả\s*lời)/i.test(t)) return 'comment';
  if (/(?:thích|like|suka|heart|thả\s*tim)/i.test(t)) return 'like';
  if (/(?:theo\s*dõi|follow|ikuti|sub)/i.test(t)) return 'follow';
  return 'unknown';
}
window.detectTaskTypeSmart = detectTaskTypeSmart;

window.openMyTasksAndClickCheck = openMyTasksAndClickCheck;
window.applyFilter = applyFilter;
window.hasInProgressTask = hasInProgressTask;
window.checkAndOpenExistingTask = checkAndOpenExistingTask;
window.inspectActivePanel = inspectActivePanel;
window.selectBestTaskInList = selectBestTaskInList;
window.startSelectedPanelTask = startSelectedPanelTask;
window.getCommentTemplateText = getCommentTemplateText;
window.uploadScreenshotToPrSocial = uploadScreenshotToPrSocial;
window.waitForProofSubmitButton = waitForProofSubmitButton;
window.clearCapturedPrUrl = clearCapturedPrUrl;
window.getPrTaskDebugSnapshot = getPrTaskDebugSnapshot;
window.openAndCancelInProgressTask = openAndCancelInProgressTask;
window.copyPrTaskLinkFallback = copyPrTaskLinkFallback;
window.getInstagramLink = getInstagramLink;
window.checkNeedsProof = checkNeedsProof;
window.clickPrOpenActionButton = clickPrOpenActionButton;
window.cancelCurrentTask = cancelCurrentTask;
window.findActiveTaskScope = findActiveTaskScope;
window.clickCheckMyFollow = clickCheckMyFollow;
window.dismissDonePanel = dismissDonePanel;
window.isCheckFinished = isCheckFinished;
window.readPrSocialTodayBalance = readPrSocialTodayBalance;
window.isCheckRejected = isCheckRejected;
window.hasMyTasksLoaded = hasMyTasksLoaded;
window.getMyTasksPageSignature = getMyTasksPageSignature;
window.filterMyTasksInstagram = filterMyTasksInstagram;
window.findMyTaskMatches = findMyTaskMatches;
window.findRejectedMyTasks = findRejectedMyTasks;
window.openMyTaskAndInspect = openMyTaskAndInspect;
window.goNextMyTasksPage = goNextMyTasksPage;


window.__prBotRunAsync = function(callId, fnName, argsJson) {
  (async function() {
    try {
      const fn = window[fnName];
      if (typeof fn !== 'function') {
        if (window.AndroidBridge && window.AndroidBridge.onJsResult) {
          window.AndroidBridge.onJsResult(callId, JSON.stringify({ error: 'fn_not_found:' + fnName }));
        }
        return;
      }
      const args = argsJson ? JSON.parse(argsJson) : [];
      const res = await fn.apply(null, args);
      if (window.AndroidBridge && window.AndroidBridge.onJsResult) {
        window.AndroidBridge.onJsResult(callId, JSON.stringify({ result: res === undefined ? null : res }));
      }
    } catch (e) {
      if (window.AndroidBridge && window.AndroidBridge.onJsResult) {
        window.AndroidBridge.onJsResult(callId, JSON.stringify({ error: String(e && e.message ? e.message : e) }));
      }
    }
  })();
};


(function installPrLinkCaptureHook() {
  if (window.__prLinkCaptureInstalled) return;
  window.__prLinkCaptureInstalled = true;
  window.__prCapturedLinks = window.__prCapturedLinks || [];
  const recordLink = (u) => {
    if (!u || typeof u !== 'string') return;
    if (__isSupportedTargetUrl(u)) {
      window.__prLastOpenedUrl = u;
      if (!window.__prCapturedLinks.includes(u)) window.__prCapturedLinks.push(u);
    }
  };
  const origOpen = window.open;
  if (typeof origOpen === 'function') {
    window.open = function(url, ...rest) {
      recordLink(url);
      return origOpen.apply(this, [url, ...rest]);
    };
  }
  document.addEventListener('click', (ev) => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (a && a.href) recordLink(a.href);
    const btn = ev.target && ev.target.closest ? ev.target.closest('[data-url],[data-href],[data-link],[data-clipboard-text]') : null;
    if (btn) {
      const cand = btn.getAttribute('data-url') || btn.getAttribute('data-href') || btn.getAttribute('data-link') || btn.getAttribute('data-clipboard-text');
      recordLink(cand);
    }
  }, true);
})();


(function installSmartBucketPenalty() {
  if (window.__prSmartPenaltyInstalled) return;
  window.__prSmartPenaltyInstalled = true;
  const origSelect = window.selectBestTaskInList;
  if (typeof origSelect === 'function') {
    window.selectBestTaskInList = async function(minRewardEn, minRewardVal, allowedObj, skipMap) {
      const penalizedBuckets = new Set();
      const cleanSkip = {};
      if (skipMap && typeof skipMap === 'object') {
        for (const [k, v] of Object.entries(skipMap)) {
          if (k.startsWith('__bucket_penalty__:')) {
            penalizedBuckets.add(k.replace('__bucket_penalty__:', ''));
          } else {
            cleanSkip[k] = v;
          }
        }
      }
      window.__prPenalizedBuckets = penalizedBuckets;
      const res = await origSelect.call(this, minRewardEn, minRewardVal, allowedObj, cleanSkip);
      if (res && typeof res === 'object' && penalizedBuckets.size > 0) {
        const t = String(res.taskType || 'follow').toLowerCase();
        const r = Number(res.reward || res.rewardUsd || 0);
        const key = t + ':' + Math.round(r * 10000);
        if (penalizedBuckets.has(key) && (res.failStreak || 0) < 1) {
          res.bucketPenaltyApplied = true;
        }
      }
      return res;
    };
  }
})();


(function installPrClipboardAndRouteHook() {
  if (window.__prClipboardHookInstalled) return;
  window.__prClipboardHookInstalled = true;
  const captureUrl = (raw) => {
    if (!raw || typeof raw !== 'string') return;
    const m = raw.match(__targetUrlRx());
    if (m && __isSupportedTargetUrl(m[0])) {
      window.__prLastOpenedUrl = m[0];
      window.__prCapturedLinks = window.__prCapturedLinks || [];
      if (!window.__prCapturedLinks.includes(m[0])) window.__prCapturedLinks.push(m[0]);
    }
  };
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = function(text) {
        captureUrl(String(text || ''));
        return origWrite(text);
      };
    }
  } catch {}
  try {
    const origExec = document.execCommand ? document.execCommand.bind(document) : null;
    if (origExec) {
      document.execCommand = function(cmd, ...args) {
        if (String(cmd || '').toLowerCase() === 'copy') {
          const sel = window.getSelection ? String(window.getSelection()) : '';
          captureUrl(sel);
        }
        return origExec(cmd, ...args);
      };
    }
  } catch {}
})();

function checkIgProfileReady(taskType = 'follow') {
  try {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'));
    const dialogText = dialogs.map(d => (d.innerText || '') + ' ' + (d.textContent || '')).join(' ');
    if (/try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu|hãy thử lại sau|chúng tôi giới hạn/i.test(dialogText)) return 'limit';

    // Dismiss mobile "Open Instagram app / Not now / Continue on web" overlay if present
    const dismissBtns = Array.from(document.querySelectorAll('button, [role="button"], a')).filter(el => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      return /^(not now|continue on web|use the web|keep using web|lúc khác|tiếp tục trên web|dùng bản web|bỏ qua|nanti saja|lanjutkan di web)$/i.test(t);
    });
    if (dismissBtns.length > 0) {
      try { dismissBtns[0].click(); } catch {}
    }

    const getVisibleText = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const scope = document.querySelector('main') || document.body;

    if (taskType === 'like' || taskType === 'comment') {
      const hasMediaAction = Array.from(scope.querySelectorAll('svg[aria-label], button[aria-label], [role="button"][aria-label]')).some(el => {
        const lbl = (el.getAttribute('aria-label') || '').trim();
        if (!/^(like|unlike|thích|bỏ thích|suka|batal suka|comment|bình luận|komentar)$/i.test(lbl)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (hasMediaAction) return 'ready';
      // Fallback: if post/reel media container is rendered and there's no full-screen login wall
      const hasPostBody = !!scope.querySelector('article, video, img[alt]');
      const isLoginWall = /log in to instagram|đăng nhập vào instagram|masuk ke instagram/i.test((document.body.innerText || '').slice(0, 400)) && !hasPostBody;
      return (hasPostBody && !isLoginWall) ? 'ready' : null;
    }

    const ready = Array.from(scope.querySelectorAll('button, [role="button"]')).some(btn => {
      const txt = getVisibleText(btn);
      if (!/^(follow|follow back|following|requested|theo\s*dõi|theo\s*dõi\s*lại|đang\s*theo\s*dõi|đã\s*yêu\s*cầu|ikuti|ikuti balik|mengikuti|diminta)$/i.test(txt)) return false;
      const rect = btn.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.top < 1400;
    });
    return ready ? 'ready' : null;
  } catch {
    return null;
  }
}

/** Klik tombol Follow di halaman profil Instagram + polling ketat deteksi limit "Try Again Later" */
async function clickFollowButton() {
  const isLimitDialogVisible = () => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'));
    const dialogText = dialogs.map(d => (d.innerText || '') + ' ' + (d.textContent || '')).join(' ');
    return /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu|hãy thử lại sau|chúng tôi giới hạn/i.test(dialogText);
  };

  try {
    if (isLimitDialogVisible()) return 'rate_limited';
    const saveBtns = Array.from(document.querySelectorAll('button, [role="button"]')).filter(el => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      return /^(not now|save info|lưu thông tin|lúc khác|bỏ qua)$/i.test(t);
    });
    if (saveBtns.length > 0 && /save your login|lưu thông tin đăng nhập/i.test(document.body.innerText || '')) {
      try { saveBtns[0].click(); } catch {}
    }

    const getVisibleText = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const dismissMobileOverlay = () => {
      const overlayBtns = Array.from(document.querySelectorAll('button, [role="button"], a')).filter(el => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const t = getVisibleText(el);
        return /^(not now|continue on web|use the web|keep using web|lúc khác|tiếp tục trên web|dùng bản web|bỏ qua|nanti saja|lanjutkan di web)$/i.test(t);
      });
      if (overlayBtns.length > 0) {
        try { overlayBtns[0].click(); } catch {}
      }
    };
    dismissMobileOverlay();

    const scope = document.querySelector('main') || document.body;
    const findProfileBtn = (regex) => {
      const matches = Array.from(scope.querySelectorAll('button, [role="button"], a, div[tabindex], span[tabindex]'))
        .filter(btn => {
          const txt = getVisibleText(btn);
          if (!regex.test(txt)) return false;
          const rect = btn.getBoundingClientRect();
          return rect.width > 24 && rect.height > 18 && rect.top >= 0 && rect.top < 1600;
        })
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      return matches[0] || null;
    };

    let followBtn = findProfileBtn(/^(follow|follow back|theo\s*dõi|theo\s*dõi\s*lại|ikuti|ikuti balik)$/i);
    if (!followBtn) {
      if (findProfileBtn(/^(following|requested|đang\s*theo\s*dõi|đã\s*yêu\s*cầu|mengikuti|diminta)$/i)) return 'already';
      const bodyTxt = (scope.innerText || document.body.innerText || '').toLowerCase();
      if (/sorry, this page isn't available|page not found|trang này không khả dụng|halaman ini tidak tersedia/i.test(bodyTxt)) {
        return 'profile_unavailable';
      }
      await new Promise(r => setTimeout(r, 800));
      dismissMobileOverlay();
      followBtn = findProfileBtn(/^(follow|follow back|theo\s*dõi|theo\s*dõi\s*lại|ikuti|ikuti balik)$/i);
      if (!followBtn) {
        if (findProfileBtn(/^(following|requested|đang\s*theo\s*dõi|đã\s*yêu\s*cầu|mengikuti|diminta)$/i)) return 'already';
        return 'button_not_found';
      }
    }

    followBtn.click();

    let confirmedAt = 0;
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 300));
      if (isLimitDialogVisible()) return 'rate_limited';

      const isFollowingConfirmed = findProfileBtn(/^(following|requested|đang\s*theo\s*dõi|đã\s*yêu\s*cầu|mengikuti|diminta)$/i);
      if (isFollowingConfirmed) {
        if (!confirmedAt) confirmedAt = Date.now();
        else if (Date.now() - confirmedAt >= 1200) return 'followed';
      }
    }

    if (isLimitDialogVisible()) return 'rate_limited';
    if (findProfileBtn(/^(following|requested|đang\s*theo\s*dõi|đã\s*yêu\s*cầu|mengikuti|diminta)$/i)) {
      return 'followed';
    }
    return 'follow_unconfirmed';
  } catch (e) {
    return 'error:' + e.message;
  }
}

/** Klik tombol Like pada postingan/reel Instagram (mobile + desktop + EN/VI/ID) */
async function clickLikeButton() {
  const isLimitDialogVisible = () => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'));
    const dialogText = dialogs.map(d => (d.innerText || '') + ' ' + (d.textContent || '')).join(' ');
    return /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu|hãy thử lại sau|chúng tôi giới hạn/i.test(dialogText);
  };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LIKE_SELECTOR = '[aria-label="Like" i], [aria-label="Thích" i], [aria-label="Suka" i]';
  const UNLIKE_SELECTOR = '[aria-label="Unlike" i], [aria-label="Bỏ thích" i], [aria-label="Batal Suka" i]';
  const COMMENT_SELECTOR = 'svg[aria-label="Comment" i], svg[aria-label="Bình luận" i], svg[aria-label="Komentar" i], [role="button"][aria-label="Comment" i], [role="button"][aria-label="Bình luận" i], [role="button"][aria-label="Komentar" i]';

  const dismissAppPrompt = () => {
    const btns = Array.from(document.querySelectorAll('button, [role="button"], a')).filter(el => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      return /^(not now|continue on web|use the web|keep using web|lúc khác|tiếp tục trên web|dùng bản web|bỏ qua|nanti saja|lanjutkan di web)$/i.test(t);
    });
    if (btns.length > 0) {
      try { btns[0].click(); } catch {}
    }
  };

  try {
    if (isLimitDialogVisible()) return 'rate_limited';
    dismissAppPrompt();

    // Tutup dialog komentar jika sedang terbuka agar tidak salah klik like komentar
    const openCommentDialog = Array.from(document.querySelectorAll('div[role="dialog"]'))
      .find(d => /\b(comments|bình luận|komentar)\b/i.test(d.innerText || '') || d.querySelector('input[placeholder*="comment" i], input[placeholder*="bình luận" i], input[placeholder*="komentar" i]'));
    if (openCommentDialog) {
      const closeSvg = openCommentDialog.querySelector('svg[aria-label="Close" i], svg[aria-label="Đóng" i], svg[aria-label="Tutup" i]');
      const closeBtn = closeSvg?.closest('[role="button"], button');
      if (closeBtn) {
        closeBtn.click();
        await sleep(500);
      }
    }

    const isVisible = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    const getPostActionRow = () => {
      const commentEls = Array.from(document.querySelectorAll(COMMENT_SELECTOR))
        .filter(el => !el.closest('div[role="dialog"]') && isVisible(el));
      for (const commentEl of commentEls) {
        const commentBtn = commentEl.closest('button, [role="button"]') || commentEl.parentElement;
        let row = commentBtn?.parentElement;
        for (let i = 0; i < 4 && row; i++) {
          if (row.querySelector(LIKE_SELECTOR) || row.querySelector(UNLIKE_SELECTOR)) {
            return row;
          }
          row = row.parentElement;
        }
      }
      return null;
    };

    const isAlreadyLiked = () => {
      const row = getPostActionRow();
      if (row) {
        return !!row.querySelector(UNLIKE_SELECTOR);
      }
      const unlikes = Array.from(document.querySelectorAll(UNLIKE_SELECTOR))
        .filter(el => !el.closest('div[role="dialog"]') && isVisible(el));
      return unlikes.some(el => {
        const r = el.getBoundingClientRect();
        return r.width >= 18 || r.height >= 18;
      });
    };
    if (isAlreadyLiked()) return 'already';

    const findLikeTarget = () => {
      const row = getPostActionRow();
      if (row) {
        const likeEl = Array.from(row.querySelectorAll(LIKE_SELECTOR)).find(isVisible);
        if (likeEl) {
          return likeEl.closest('button, [role="button"]') || likeEl.parentElement || likeEl;
        }
      }

      const likeEls = Array.from(document.querySelectorAll(LIKE_SELECTOR))
        .filter(el => !el.closest('div[role="dialog"]') && isVisible(el));
      const bigLikeEl = likeEls.find(el => {
        const r = el.getBoundingClientRect();
        return r.width >= 18 || r.height >= 18;
      }) || likeEls[0];
      if (bigLikeEl) {
        return bigLikeEl.closest('button, [role="button"]') || bigLikeEl.parentElement || bigLikeEl;
      }

      return null;
    };

    let likeTarget = null;
    const deadline = Date.now() + 9000;
    while (!likeTarget && Date.now() < deadline) {
      dismissAppPrompt();
      if (isAlreadyLiked()) return 'already';
      likeTarget = findLikeTarget();
      if (!likeTarget) await sleep(400);
    }

    if (!likeTarget) {
      const mediaEl = Array.from(document.querySelectorAll('article video, article img, main video, main img'))
        .find(el => {
          const r = el.getBoundingClientRect();
          return r.width >= 180 && r.height >= 180 && r.top >= 0 && r.top < window.innerHeight;
        });
      if (mediaEl) {
        try {
          mediaEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
          await sleep(1400);
          if (isAlreadyLiked()) return 'liked';
        } catch {}
      }
      return 'button_not_found';
    }

    try { likeTarget.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
    await sleep(400);

    ['pointerdown', 'mouseover', 'mouseenter', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(evtType => {
      try { likeTarget.dispatchEvent(new MouseEvent(evtType, { bubbles: true, cancelable: true })); } catch {}
    });
    if (typeof likeTarget.click === 'function') {
      likeTarget.click();
    }

    await sleep(1500);
    if (isLimitDialogVisible()) return 'rate_limited';

    let confirmed = isAlreadyLiked();
    if (!confirmed) {
      const mediaEl = Array.from(document.querySelectorAll('article video, article img, main video, main img'))
        .find(el => {
          const r = el.getBoundingClientRect();
          return r.width >= 180 && r.height >= 180 && r.top >= 0 && r.top < window.innerHeight;
        });
      if (mediaEl) {
        try {
          mediaEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
          await sleep(1200);
          confirmed = isAlreadyLiked();
        } catch {}
      }
    }
    return confirmed ? 'liked' : 'liked_unconfirmed';
  } catch (e) {
    return 'error:' + e.message;
  }
}

async function submitComment(commentText, accountUsername = '') {
  const isLimitDialogVisible = () => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'));
    const dialogText = dialogs.map(d => (d.innerText || '') + ' ' + (d.textContent || '')).join(' ');
    return /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu/i.test(dialogText);
  };

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm = s => String(s || '').normalize('NFC').replace(/\uFE0F/g, '').replace(/\s+/g, '');
  const logs = [];

  try {
    if (isLimitDialogVisible()) return { status: 'rate_limited', logs };
    if (!commentText) return { status: 'no_comment_text', logs };
    const dismissBtns = Array.from(document.querySelectorAll('button, [role="button"], a')).filter(el => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      return /^(not now|continue on web|use the web|keep using web|lúc khác|tiếp tục trên web|dùng bản web|bỏ qua|nanti saja|lanjutkan di web)$/i.test(t);
    });
    if (dismissBtns.length > 0) { try { dismissBtns[0].click(); } catch {} }

    const INPUT_SELECTOR = 'input[placeholder*="comment" i], input[placeholder*="bình luận" i], input[placeholder*="komentar" i], input[aria-label*="comment" i], input[aria-label*="bình luận" i], input[aria-label*="komentar" i], textarea[aria-label*="comment" i], textarea[aria-label*="bình luận" i], textarea[aria-label*="komentar" i], textarea[placeholder*="comment" i], textarea[placeholder*="bình luận" i], textarea[placeholder*="komentar" i], div[role="textbox"][contenteditable="true"]';
    const findCommentDialog = () => {
      const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]'));
      return dialogs.find(d =>
        d.querySelector(INPUT_SELECTOR) ||
        /(?:\b(?:comments|komentar)\b|bình\s*luận)/i.test((d.innerText || '').slice(0, 220))
      ) || null;
    };

    let dialog = findCommentDialog();
    if (!dialog) {
      // Pada halaman postingan (/p/...), kolom komentar sering sudah ada langsung di halaman tanpa div[role="dialog"]
      const inlineInput = document.querySelector('textarea[aria-label*="comment" i], textarea[placeholder*="comment" i], textarea[placeholder*="bình luận" i], textarea[placeholder*="komentar" i], input[placeholder*="comment" i], input[placeholder*="bình luận" i], input[placeholder*="komentar" i]');
      if (inlineInput) {
        dialog = inlineInput.closest('article, main, section') || document.body;
      } else {
        const commentSvg = Array.from(document.querySelectorAll('svg[aria-label="Comment" i], svg[aria-label="Bình luận" i], svg[aria-label="Komentar" i]'))
          .find(svg => !svg.closest('div[role="dialog"]'));
        const commentBtn = commentSvg?.closest('[role="button"], button') || commentSvg?.parentElement;
        if (commentBtn) commentBtn.click();

        const dlDeadline = Date.now() + 8000;
        while (!dialog && Date.now() < dlDeadline) {
          await sleep(300);
          dialog = findCommentDialog();
        }
        if (!dialog) {
          const fallbackInline = document.querySelector('textarea[aria-label*="comment" i], textarea[placeholder*="comment" i], textarea[placeholder*="bình luận" i], textarea[placeholder*="komentar" i], input[placeholder*="comment" i], input[placeholder*="bình luận" i], input[placeholder*="komentar" i]');
          if (fallbackInline) dialog = fallbackInline.closest('article, main, section') || document.body;
        }
      }
    }

    if (!dialog) return { status: 'comment_dialog_not_found', logs };
    logs.push('Panel komentar terbuka');

    // Cari input dengan fallback berurutan di dalam dialog
    let inputEl = null;
    let strategy = '';
    const inpDeadline = Date.now() + 4000;
    while (!inputEl && Date.now() < inpDeadline) {
      inputEl = dialog.querySelector('input[placeholder*="comment" i], input[placeholder*="bình luận" i], input[placeholder*="komentar" i], input[aria-label*="comment" i], input[aria-label*="bình luận" i], input[aria-label*="komentar" i]');
      if (inputEl) { strategy = 'a'; break; }
      inputEl = dialog.querySelector('textarea[aria-label*="comment" i], textarea[aria-label*="bình luận" i], textarea[aria-label*="komentar" i], textarea[placeholder*="comment" i], textarea[placeholder*="bình luận" i], textarea[placeholder*="komentar" i]');
      if (inputEl) { strategy = 'b'; break; }
      inputEl = dialog.querySelector('div[role="textbox"][contenteditable="true"]');
      if (inputEl) { strategy = 'c'; break; }
      await sleep(300);
    }

    if (!inputEl) return { status: 'textarea_not_found', logs };
    logs.push(`Input komentar ditemukan (strategi: ${strategy})`);

    // Focus dulu, lalu cari ulang input karena React IG bisa me-remount elemen saat focus
    inputEl.focus();
    inputEl.click();
    await sleep(200);
    inputEl = dialog.querySelector(INPUT_SELECTOR) || inputEl;
    inputEl.focus();

    if (inputEl.tagName === 'INPUT' || inputEl.tagName === 'TEXTAREA') {
      try {
        document.execCommand('selectAll', false, null);
        document.execCommand('insertText', false, commentText);
      } catch {}
      await sleep(150);

      if (norm(inputEl.value) !== norm(commentText)) {
        const proto = inputEl.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(inputEl, commentText);
        else inputEl.value = commentText;
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, data: commentText, inputType: 'insertText' }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else {
      try {
        inputEl.textContent = '';
        inputEl.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, data: commentText, inputType: 'insertText' }));
        document.execCommand('insertText', false, commentText);
        if (norm(inputEl.innerText) !== norm(commentText)) {
          inputEl.textContent = commentText;
        }
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, data: commentText, inputType: 'insertText' }));
      } catch {}
    }
    await sleep(450);

    const filledVal = inputEl.tagName === 'INPUT' || inputEl.tagName === 'TEXTAREA' ? inputEl.value : inputEl.innerText;
    if (!filledVal || norm(filledVal) !== norm(commentText)) {
      return { status: 'comment_fill_failed', logs };
    }
    logs.push('Teks terisi');

    // Cari tombol kirim di form sekitar input terlebih dahulu, baru di dalam dialog (tanpa aria-haspopup)
    let postBtn = null;
    const formScope = inputEl.closest('form') || inputEl.parentElement?.parentElement || dialog;
    const btnDeadline = Date.now() + 3000;
    while (!postBtn && Date.now() < btnDeadline) {
      const candidates = [
        ...Array.from(formScope.querySelectorAll('[role="button"], button')),
        ...Array.from(dialog.querySelectorAll('[role="button"], button')),
      ];
      postBtn = candidates.find(b => {
        if (b.hasAttribute('aria-haspopup')) return false;
        const t = (b.innerText || b.textContent || '').trim().toLowerCase();
        if (t === 'post' || t === 'đăng' || t === 'kirim' || t === 'posting') return true;
        return !!b.querySelector('svg[aria-label="Post" i], svg[aria-label="Đăng" i], svg[aria-label="Send" i], svg[aria-label="Kirim" i], svg[aria-label="Posting" i]');
      }) || null;
      if (!postBtn) await sleep(250);
    }

    if (postBtn && !postBtn.disabled) {
      logs.push('Tombol kirim ditemukan');
      postBtn.click();
    } else {
      logs.push('Tombol kirim fallback Enter');
      ['keydown', 'keypress', 'keyup'].forEach(ev => {
        inputEl.dispatchEvent(new KeyboardEvent(ev, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      });
      const formEl = inputEl.closest('form');
      if (formEl) {
        formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
    }

    // Verifikasi komentar muncul di dialog (poll 300ms, maks 10 dtk)
    const targetNorm = norm(commentText);
    const verDeadline = Date.now() + 10000;
    let verifiedLink = null;
    while (Date.now() < verDeadline) {
      await sleep(300);
      if (isLimitDialogVisible()) return { status: 'rate_limited', logs };

      const spinner = dialog.querySelector('[role="progressbar"]');
      if (spinner) continue;

      const times = Array.from(dialog.querySelectorAll('time[datetime]'));
      for (const tEl of times) {
        const dtMs = Date.parse(tEl.getAttribute('datetime') || '');
        if (!Number.isFinite(dtMs) || Math.abs(Date.now() - dtMs) > 180000) continue;

        let item = tEl.closest('li, div[role="listitem"]') || tEl.parentElement?.parentElement?.parentElement;
        for (let k = 0; k < 4 && item && item !== dialog; k++) {
          const itemTextNorm = norm(item.innerText || '');
          if (itemTextNorm.includes(targetNorm)) {
            if (accountUsername) {
              const cleanUser = accountUsername.replace(/^@/, '').toLowerCase();
              const hasUserLink = !!item.querySelector(`a[href="/${cleanUser}/"]`);
              if (!hasUserLink) {
                item = item.parentElement;
                continue;
              }
            }
            const permEl = item.querySelector('a[href*="/c/"]');
            verifiedLink = permEl ? permEl.getAttribute('href') : '(terverifikasi)';
            break;
          }
          item = item.parentElement;
        }
        if (verifiedLink) break;
      }
      if (!verifiedLink) {
        const curInp = dialog.querySelector(INPUT_SELECTOR);
        const curVal = curInp ? (curInp.tagName === 'INPUT' || curInp.tagName === 'TEXTAREA' ? curInp.value : curInp.innerText) : '';
        if (!norm(curVal)) {
          const dialogNorm = norm(dialog.innerText || '');
          if (dialogNorm.includes(targetNorm)) {
            verifiedLink = '(mobile-verified)';
          }
        }
      }
      if (verifiedLink) break;
    }

    if (verifiedLink) {
      logs.push(`Komentar terverifikasi di panel (permalink ${verifiedLink})`);
      return { status: 'commented', logs, permalink: verifiedLink };
    }

    if (!postBtn) {
      const diagBtns = Array.from(dialog.querySelectorAll('[role="button"], button'))
        .slice(0, 15)
        .map(b => (b.innerText || b.textContent || '').trim())
        .filter(Boolean);
      logs.push(`Diagnosis tombol dialog: ${diagBtns.join(' | ')}`);
      return { status: 'post_button_not_found', logs };
    }

    return { status: 'comment_not_visible_after_post', logs };
  } catch (e) {
    return { status: 'error:' + e.message, logs };
  }
}

async function verifyOrRefollowIg() {
  const isLimitVisible = () => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'));
    const dialogText = dialogs.map(d => (d.innerText || '') + ' ' + (d.textContent || '')).join(' ');
    return /try again later|we limit how often|action blocked|coba lagi nanti|tindakan diblokir|kami membatasi seberapa sering|silakan coba beberapa saat lagi|kami membatasi aktivitas tertentu/i.test(dialogText);
  };

  const getVisibleText = (el) => {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll('svg, img').forEach(n => n.remove());
    return (clone.innerText || clone.textContent || '').trim().toLowerCase();
  };

  try {
    if (isLimitVisible()) return 'rate_limited';
    const scope = document.querySelector('header') || document.querySelector('main') || document.body;
    const findBtn = (rx) => {
      const btns = Array.from(scope.querySelectorAll('button, [role="button"]'));
      return btns.find(b => {
        const txt = getVisibleText(b);
        if (!rx.test(txt)) return false;
        const r = b.getBoundingClientRect();
        if (r && r.top > 1400) return false;
        return true;
      });
    };

    const FOLLOWING_RX = /^(following|requested|đang\s*theo\s*dõi|đã\s*yêu\s*cầu|mengikuti|diminta)$/i;
    const FOLLOW_RX = /^(follow|follow back|theo\s*dõi|theo\s*dõi\s*lại|ikuti|ikuti balik)$/i;
    if (findBtn(FOLLOWING_RX)) return 'already_followed';
    const followBtn = findBtn(FOLLOW_RX);
    if (!followBtn) return 'button_not_found';

    followBtn.click();
    let confirmedAt = 0;
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 300));
      if (isLimitVisible()) return 'rate_limited';
      if (!findBtn(FOLLOW_RX) && findBtn(FOLLOWING_RX)) {
        if (!confirmedAt) confirmedAt = Date.now();
        else if (Date.now() - confirmedAt >= 1500) return 'refollowed';
      }
    }
    if (isLimitVisible()) return 'rate_limited';
    if (!findBtn(FOLLOW_RX) && findBtn(FOLLOWING_RX)) return 'refollowed';
    return 'unconfirmed';
  } catch (e) {
    return 'error:' + e.message;
  }
}

window.checkIgProfileReady = checkIgProfileReady;
window.clickFollowButton = clickFollowButton;
window.clickLikeButton = clickLikeButton;
window.submitComment = submitComment;
window.verifyOrRefollowIg = verifyOrRefollowIg;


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

async function warmupIgAfterAction(taskType = 'follow') {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rand = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
  try {
    const startMs = Date.now();
    // Scroll down naturally 2-3 steps over ~2.2-3.0s
    const steps = rand(2, 3);
    for (let i = 0; i < steps; i++) {
      if (Date.now() - startMs > 2900) break;
      const dist = rand(220, 460);
      try { window.scrollBy({ top: dist, behavior: 'smooth' }); } catch { window.scrollBy(0, dist); }
      await sleep(rand(550, 850));
    }
    // Gently scroll back up a little (and tap a visible post only briefly if on profile)
    if (taskType === 'follow' && Date.now() - startMs < 2400) {
      try {
        const posts = Array.from(document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')).filter(el => {
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 40 && r.top >= 0 && r.top < window.innerHeight;
        });
        if (posts.length > 0 && Math.random() < 0.45) {
          posts[rand(0, Math.min(posts.length - 1, 2))].click();
          await sleep(rand(600, 900));
        }
      } catch {}
    } else {
      try { window.scrollBy({ top: -rand(140, 280), behavior: 'smooth' }); } catch {}
      await sleep(rand(350, 550));
    }
    return 'warmed_ig';
  } catch {
    return 'warm_skip';
  }
}

window.warmupIgAfterAction = warmupIgAfterAction;


async function runIgWarmupRound(opts = {}) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rand = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
  const out = { views: 0, likes: 0, follows: 0, actions: [] };
  const isShown = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0;
  };
  try {
    // 1. Watch Stories if on Home feed
    if (opts.watchStory && !/\/reels?\//i.test(location.pathname)) {
      const storyBtns = Array.from(document.querySelectorAll('button[aria-label], [role="button"][aria-label]')).filter(el => {
        if (!isShown(el)) return false;
        const r = el.getBoundingClientRect();
        if (r.top > 320 || r.height < 42) return false;
        const lbl = (el.getAttribute('aria-label') || '').toLowerCase();
        return /story|tin của|cerita/i.test(lbl) && !/add to|thêm vào/i.test(lbl);
      });
      if (storyBtns.length > 0) {
        try {
          storyBtns[rand(0, Math.min(storyBtns.length - 1, 2))].click();
          out.actions.push('Mở story');
          const count = rand(2, 3);
          for (let i = 0; i < count; i++) {
            await sleep(rand(2200, 3600));
            out.views++;
            if (opts.doLike && opts.canLikeMore && out.likes === 0 && Math.random() < 0.35) {
              const sLike = Array.from(document.querySelectorAll('[aria-label="Like" i], [aria-label="Thích" i], [aria-label="Suka" i]'))
                .find(el => isShown(el));
              if (sLike) {
                (sLike.closest('button, [role="button"]') || sLike).click();
                out.likes++;
                out.actions.push('Tim story');
                await sleep(500);
              }
            }
            const nextBtn = Array.from(document.querySelectorAll('button[aria-label], [role="button"][aria-label]'))
              .find(el => isShown(el) && /next|tiếp|berikutnya/i.test(el.getAttribute('aria-label') || ''));
            if (nextBtn) nextBtn.click();
          }
          const closeBtn = Array.from(document.querySelectorAll('button[aria-label], [role="button"][aria-label], svg[aria-label]'))
            .find(el => /close|đóng|tutup/i.test(el.getAttribute('aria-label') || ''));
          if (closeBtn) (closeBtn.closest('button, [role="button"]') || closeBtn).click();
          else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await sleep(600);
        } catch {}
      }
    }

    // 2. Scroll / watch Videos or Reels & occasionally Like
    if (opts.watchVideo) {
      const steps = rand(2, 3);
      for (let i = 0; i < steps; i++) {
        try {
          window.scrollBy({ top: Math.max(window.innerHeight * 0.78, 480), behavior: 'smooth' });
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));
        } catch {
          window.scrollBy(0, 520);
        }
        out.views++;
        await sleep(rand(2800, 4600));
        if (opts.doLike && opts.canLikeMore && out.likes === 0 && Math.random() < 0.4) {
          const likeEl = Array.from(document.querySelectorAll('[aria-label="Like" i], [aria-label="Thích" i], [aria-label="Suka" i]'))
            .find(el => {
              if (!isShown(el) || el.closest('[role="dialog"]')) return false;
              const r = el.getBoundingClientRect();
              return r.top >= 40 && r.top <= window.innerHeight - 40 && (r.width >= 16 || r.height >= 16);
            });
          if (likeEl) {
            const target = likeEl.closest('button, [role="button"]') || likeEl;
            try { target.click(); out.likes++; out.actions.push('Tim video'); } catch {}
            await sleep(600);
          }
        }
      }
    }

    // 3. Follow at most 1 account per day when enabled & quota allows
    if (opts.doFollow && opts.canFollowMore && out.follows === 0) {
      const followRx = /^(?:follow|theo\s*dõi|ikuti)$/i;
      const followedRx = /^(?:following|requested|đang\s*theo\s*dõi|đã\s*yêu\s*cầu|mengikuti|diminta)$/i;
      const btns = Array.from(document.querySelectorAll('button, [role="button"]')).filter(el => {
        if (!isShown(el)) return false;
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.top > window.innerHeight * 1.3) return false;
        const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        return followRx.test(t);
      });
      if (btns.length > 0) {
        const b = btns[0];
        try {
          b.scrollIntoView({ behavior: 'instant', block: 'center' });
          b.click();
          await sleep(1600);
          const afterTxt = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
          if (followedRx.test(afterTxt)) {
            out.follows = 1;
            out.actions.push('Follow 1 acc');
          }
        } catch {}
      }
    }
    return out;
  } catch (e) {
    out.actions.push('err:' + e.message);
    return out;
  }
}
window.runIgWarmupRound = runIgWarmupRound;

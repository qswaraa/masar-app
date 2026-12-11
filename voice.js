'use strict';

const VoiceStudio = (() => {
  const labels = { alone: 'مفهومة بوضوح', help: 'مفهومة بعد تلميح', again: 'نجرّبها بهدوء تاني' };
  const modes = { practice: 'تدريب', baseline: 'أول محاولة قبل النموذج', transfer: 'موقف حقيقي' };

  const audio = new Audio();
  let group = 'phrases'; // 'phrases' | 'words' | 'custom'
  let position = 0;
  let part = 'phrase'; // 'word' | 'phrase'
  let obsMode = 'practice';
  let paceTimer = null;
  let activeChunk = -1;
  let paceSlow = true;
  let paceTotal = 0;
  let job = null;
  let tempChildTakeUrl = '';
  let pendingMomModel = null; // {key, url, blob}
  let statusMsg = '';
  let statusErr = false;
  let audioSeq = 0;

  function voiceStore() {
    return Store.getState().data.moaz.voice;
  }

  function getList() {
    if (group === 'phrases') {
      return MoazData.pacedPhrases.map(p => ({
        id: p.id,
        word: p.chunks.join(' '),
        phrase: p.chunks.join(' '),
        chunks: p.chunks,
        context: p.context
      }));
    }
    if (group === 'words') {
      return speechWords.map(w => ({
        id: w.id,
        word: w.word,
        phrase: w.phrase,
        chunks: w.phrase.split(/\s+/),
        context: 'نموذج مصري مسجّل'
      }));
    }
    return voiceStore().words.map(w => ({
      id: w.id,
      word: w.word,
      phrase: w.phrase || w.word,
      chunks: (w.phrase || w.word).split(/\s+/),
      context: w.target ? `هدف الأخصائي: ${w.target}` : 'كلمة مضافة للتدريب'
    }));
  }

  function currentItem() {
    const list = getList();
    if (!list.length) return null;
    if (position >= list.length) position = 0;
    return list[position];
  }

  function itemKey(item) {
    if (!item) return '';
    return `${item.id}:${group === 'phrases' ? 'phrase' : part}`;
  }

  function getModel(item) {
    if (!item) return null;
    const k = itemKey(item);
    if (pendingMomModel && pendingMomModel.key === k) {
      return { source: pendingMomModel.url, label: 'نموذج ماما (قبل الحفظ)', saved: false };
    }
    const savedMom = voiceStore().models[k];
    if (savedMom) return { source: savedMom, label: 'نموذج ماما المحفوظ', saved: true };
    if (group === 'words' && part === 'word' && speechAudio[item.id]) {
      return { source: speechAudio[item.id], label: 'نموذج مصري مسجّل · يعمل بدون إنترنت', saved: false };
    }
    return null;
  }

  function updatePaceHighlight() {
    const host = document.querySelector('[data-voice-host]');
    if (!host) return;
    host.querySelectorAll('.pace-chunk').forEach((el, idx) => {
      el.classList.toggle('active', idx === activeChunk);
    });
    host.querySelectorAll('.pace-dot').forEach((el, idx) => {
      el.classList.toggle('active', idx === activeChunk);
    });
    const paceBtn = host.querySelector('[data-voice="pace"]');
    if (paceBtn) {
      paceBtn.textContent = paceTimer ? 'إيقاف الإيقاع' : '▶ شغّل الإيقاع البصري';
    }
  }

  function stopPace() {
    if (paceTimer) {
      clearInterval(paceTimer);
      paceTimer = null;
    }
    activeChunk = -1;
    paceTotal = 0;
  }

  function stopAudio() {
    audioSeq++;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  function releaseStream(stream) {
    stream?.getTracks?.().forEach(t => t.stop());
  }

  function stopAll() {
    stopPace();
    stopAudio();
    if (job) {
      const old = job;
      job = null;
      clearTimeout(old.timer);
      try { if (old.recorder?.state === 'recording') old.recorder.stop(); } catch {}
      releaseStream(old.stream);
    }
    if (tempChildTakeUrl) {
      URL.revokeObjectURL(tempChildTakeUrl);
      tempChildTakeUrl = '';
    }
    if (pendingMomModel) {
      URL.revokeObjectURL(pendingMomModel.url);
      pendingMomModel = null;
    }
    statusMsg = '';
    statusErr = false;
  }

  function runPaceInterval() {
    if (paceTimer) clearInterval(paceTimer);
    const interval = paceSlow ? 950 : 650;
    paceTimer = setInterval(() => {
      activeChunk++;
      if (activeChunk >= paceTotal) {
        stopPace();
        updatePaceHighlight();
        return;
      }
      updatePaceHighlight();
    }, interval);
  }

  function startPacing(chunksCount) {
    stopPace();
    if (!chunksCount) return;
    paceTotal = chunksCount;
    activeChunk = 0;
    runPaceInterval();
    updatePaceHighlight();
  }

  async function playModel(src) {
    stopAudio();
    const seq = ++audioSeq;
    audio.src = src;
    try {
      await audio.play();
      if (seq !== audioSeq) return;
      statusMsg = 'اسمع النموذج بهدوء.';
      statusErr = false;
    } catch {
      if (seq !== audioSeq) return;
      statusMsg = 'تعذّر تشغيل الصوت هنا. تقدر تقرأ بمساعدة الإيقاع البصري أو تسجّل ماما نموذجًا.';
      statusErr = true;
    }
    paint();
  }

  function finishRecord(cur) {
    if (job !== cur || cur.stopping || cur.recorder?.state !== 'recording') return;
    cur.stopping = true;
    clearTimeout(cur.timer);
    try { cur.recorder.stop(); }
    catch { stopAll(); statusMsg = 'التسجيل ما اكتملش. جرّب تاني.'; statusErr = true; }
    finally { releaseStream(cur.stream); }
    paint();
  }

  async function toggleRecord(kind) {
    if (job) {
      if (job.kind !== kind) return;
      if (job.recorder) finishRecord(job);
      else { stopAll(); statusMsg = 'تم إلغاء التسجيل.'; paint(); }
      return;
    }
    const item = currentItem();
    if (!item) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      statusMsg = 'الميكروفون غير متاح في هذا الفتح المباشر. افتح عبر تطبيق الشاشة الرئيسية أو تدرّب بالقرص البصري لسرعة الكلام.';
      statusErr = true;
      paint();
      return;
    }
    stopAudio();
    const cur = { kind, key: itemKey(item), chunks: [] };
    job = cur;
    statusMsg = 'جاري تجهيز الميكروفون... لو ظهر إذن اضغط سماح.';
    statusErr = false;
    paint();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (job !== cur) { releaseStream(stream); return; }
      cur.stream = stream;
      const mime = ['audio/webm;codecs=opus', 'audio/mp4'].find(m => MediaRecorder.isTypeSupported(m));
      const recorder = cur.recorder = new MediaRecorder(stream, { audioBitsPerSecond: 48000, ...(mime ? { mimeType: mime } : {}) });
      recorder.ondataavailable = e => { if (e.data.size) cur.chunks.push(e.data); };
      recorder.onerror = () => { if (job === cur) { stopAll(); statusMsg = 'حصلت مشكلة أثناء التسجيل.'; statusErr = true; paint(); } };
      recorder.onstop = () => {
        releaseStream(stream);
        clearTimeout(cur.timer);
        if (job !== cur) return;
        job = null;
        const blob = new Blob(cur.chunks, { type: recorder.mimeType || 'audio/webm' });
        if (!blob.size) {
          statusMsg = 'التسجيل طلع فاضي. جرّب تتكلم بعد ما تبدأ.';
          statusErr = true;
          paint();
          return;
        }
        const url = URL.createObjectURL(blob);
        if (kind === 'child') {
          if (tempChildTakeUrl) URL.revokeObjectURL(tempChildTakeUrl);
          tempChildTakeUrl = url;
          statusMsg = 'اتسجّلت محاولتك مؤقتًا (لا تُحفظ). اسمعها وشوف هل سرعتك مريحة وواضحة.';
        } else {
          if (pendingMomModel) URL.revokeObjectURL(pendingMomModel.url);
          pendingMomModel = { key: cur.key, url, blob };
          statusMsg = 'نموذج ماما جاهز. اضغطي «احفظي نموذج ماما» لتثبيته.';
        }
        statusErr = false;
        paint();
      };
      recorder.start();
      cur.timer = setTimeout(() => finishRecord(cur), 12000);
      statusMsg = 'بنسجّل دلوقتي... اتكلم بهدوء مع النقط البصرية وبعدها اضغط إيقاف.';
      statusErr = false;
      paint();
    } catch {
      if (job !== cur) return;
      job = null;
      statusMsg = 'التسجيل محتاج إذن الميكروفون (أو فتح عبر رابط التطبيق المحلي). تقدر تتدرّب عادي بالضوء البصري.';
      statusErr = true;
      paint();
    }
  }

  function saveMomModel() {
    if (!pendingMomModel) return;
    if (pendingMomModel.blob.size > 240000) {
      statusMsg = 'التسجيل طويل على الحفظ. سجّلي جملة أقصر.';
      statusErr = true;
      paint();
      return;
    }
    const target = pendingMomModel;
    const reader = new FileReader();
    reader.onerror = () => {
      statusMsg = 'تعذّر قراءة التسجيل للحفظ. جرّبي تسجيلًا جديدًا.';
      statusErr = true;
      paint();
    };
    reader.onload = () => {
      if (pendingMomModel !== target) return;
      const models = voiceStore().models;
      const prev = models[target.key];
      models[target.key] = reader.result;
      const ok = Store.persist();
      if (!ok) {
        if (prev !== undefined) models[target.key] = prev;
        else delete models[target.key];
        statusMsg = 'مساحة الحفظ على الجهاز ممتلئة؛ النموذج متاح لهذه الجلسة فقط.';
        statusErr = true;
        paint();
        return;
      }
      URL.revokeObjectURL(target.url);
      pendingMomModel = null;
      statusMsg = 'تم حفظ نموذج ماما على الجهاز.';
      statusErr = false;
      paint();
    };
    reader.readAsDataURL(target.blob);
  }

  function deleteMomModel() {
    const item = currentItem();
    if (!item) return;
    const k = itemKey(item);
    const hadSaved = CommonData.hasKey(voiceStore().models, k);
    if (!hadSaved && pendingMomModel?.key !== k) return;
    if (!confirm('تحذف نموذج ماما لهذه الكلمة/الجملة؟')) return;
    if (pendingMomModel?.key === k) {
      URL.revokeObjectURL(pendingMomModel.url);
      pendingMomModel = null;
    }
    if (hadSaved) {
      delete voiceStore().models[k];
      Store.persist();
    }
    statusMsg = 'تم حذف نموذج ماما.';
    statusErr = false;
    paint();
  }

  function deleteCustomWord(id) {
    const list = voiceStore().words;
    const idx = list.findIndex(w => w.id === id);
    if (idx < 0) return;
    if (!confirm('تحذف هذه الكلمة المضافة وملاحظاتها؟')) return;
    stopAll();
    list.splice(idx, 1);
    delete voiceStore().models[`${id}:word`];
    delete voiceStore().models[`${id}:phrase`];
    delete voiceStore().notes[`${id}:word`];
    delete voiceStore().notes[`${id}:phrase`];
    if (position >= list.length) position = Math.max(0, list.length - 1);
    Store.persist();
    statusMsg = 'تم حذف الكلمة.';
    statusErr = false;
    paint();
  }

  function markSelfDone() {
    const item = currentItem();
    if (!item) return;
    const text = group === 'phrases' ? item.phrase : item[part];
    Store.addLog({
      module: 'speech',
      activity: group === 'phrases' || part === 'phrase' ? 'speech-phrase' : 'speech-word',
      title: `تدريب ذاتي للنطق · ${text}`,
      mode: obsMode,
      support: 'independent',
      outcome: 'achieved',
      context: 'home',
      note: 'أكمل معاذ التدريب بالإيقاع البصري بنفسه.'
    });
    Store.markCompleted(item.id);
    Store.markDailyStep('moaz-speech');
    statusMsg = 'ممتاز يا معاذ! اتسجّل تدريب النهارده في تقدّمك.';
    statusErr = false;
    paint();
  }

  function rateClarity(rating) {
    const item = currentItem();
    if (!item || !CommonData.hasKey(labels, rating)) return;
    const k = itemKey(item);
    voiceStore().notes[k] = rating;
    const text = group === 'phrases' ? item.phrase : item[part];
    Store.addLog({
      module: 'speech',
      activity: group === 'phrases' || part === 'phrase' ? 'speech-phrase' : 'speech-word',
      title: `نطق وسرعة الكلام · ${text}`,
      mode: obsMode,
      support: rating === 'alone' ? 'independent' : rating === 'help' ? 'hint' : 'model',
      outcome: rating === 'alone' ? 'achieved' : rating === 'help' ? 'partial' : 'retry',
      context: 'home',
      note: `تقييم الوضوح وسرعة الكلام: ${labels[rating]}`
    });
    Store.markCompleted(item.id);
    Store.markDailyStep('moaz-speech');
    statusMsg = 'اتسجلت الملاحظة في متابعة معاذ.';
    statusErr = false;
    paint();
  }

  function renderHtml() {
    const list = getList();
    const item = currentItem();
    const src = item ? getModel(item) : null;
    const busy = Boolean(job);
    const chunks = item ? (group === 'words' && part === 'word' ? [item.word] : item.chunks) : [];
    const isBaseline = obsMode === 'baseline';

    return `
      <div class="stack">
        <div class="tabs" role="group" aria-label="نوع تدريب النطق">
          <button type="button" data-voice="group" data-val="phrases" aria-pressed="${group === 'phrases'}">جمل يومية بإيقاع هادئ (${MoazData.pacedPhrases.length})</button>
          <button type="button" data-voice="group" data-val="words" aria-pressed="${group === 'words'}">كلمات بنماذج مصرية (${speechWords.length})</button>
          <button type="button" data-voice="group" data-val="custom" aria-pressed="${group === 'custom'}">كلمات مضافة (${voiceStore().words.length})</button>
        </div>

        ${!item ? `
          <div class="panel">
            <strong>لسّه مفيش كلمات مضافة</strong>
            <p class="muted">تقدر تضيف كلمات من المدرسة أو كلمات يحددها الأخصائي من النموذج تحت.</p>
          </div>
        ` : `
          <div class="panel stack">
            <div class="actions" style="justify-content:space-between">
              <span class="chip">${AppUtil.esc(item.context)}</span>
              <span class="muted">${AppUtil.num(position + 1)} من ${AppUtil.num(list.length)}</span>
            </div>

            ${group !== 'phrases' ? `
              <div class="tabs">
                <button type="button" data-voice="part" data-val="word" aria-pressed="${part === 'word'}">كلمة واحدة</button>
                <button type="button" data-voice="part" data-val="phrase" aria-pressed="${part === 'phrase'}">في جملة</button>
              </div>
            ` : ''}

            <div>
              <p class="muted" style="margin:0 0 6px">الدليل البصري لسرعة الكلام (اضغط «شغّل الإيقاع» واتكلم مع كل ضوء):</p>
              <div class="pace-chunks" aria-live="off">
                ${chunks.map((c, idx) => `
                  <span class="pace-chunk ${activeChunk === idx ? 'active' : ''}">${AppUtil.esc(c)}</span>
                  ${idx < chunks.length - 1 ? `<span class="pace-dot ${activeChunk === idx ? 'active' : ''}" title="وقفة نفس قصيرة"></span>` : ''}
                `).join('')}
              </div>
            </div>

            <div class="actions">
              <button type="button" class="primary" data-voice="pace">${paceTimer ? 'إيقاف الإيقاع' : '▶ شغّل الإيقاع البصري'}</button>
              <button type="button" class="ghost" data-voice="pace-speed">${paceSlow ? 'السرعة: هادئة جدًا' : 'السرعة: طبيعية'}</button>
              ${isBaseline
                ? `<span class="chip warn">وضع خط البداية: اسمع أول محاولة قبل أي نموذج</span>`
                : src
                  ? `<button type="button" class="secondary" data-voice="play-model">🔊 اسمع النموذج</button>`
                  : `<span class="chip warn">لا يوجد صوت مسجّل لهذه الجملة — استخدم الإيقاع أو نموذج ماما</span>`}
            </div>

            <div class="actions">
              <button type="button" class="${job?.kind === 'child' ? 'warn-btn' : 'secondary'}" data-voice="record" data-kind="child" ${busy && job.kind !== 'child' ? 'disabled' : ''}>
                ${job?.kind === 'child' ? '■ وقّف التسجيل' : '🎙 سجّل محاولتك (مؤقت)'}
              </button>
              <button type="button" data-voice="play-take" ${!tempChildTakeUrl || busy ? 'disabled' : ''}>▷ اسمع صوتك</button>
              <button type="button" class="ok-btn" data-voice="self-done">✓ تدرّبت عليها بهدوء وبوضوح</button>
              ${group === 'custom' ? `<button type="button" class="ghost" data-voice="del-word" data-id="${AppUtil.esc(item.id)}">🗑 حذف الكلمة</button>` : ''}
            </div>
            <small class="muted">${src && !isBaseline ? src.label : 'محاولة معاذ الصوتية مؤقتة ولا تُحفظ على الجهاز.'}</small>

            ${statusMsg ? `<div class="feedback-box ${statusErr ? 'warn' : 'ok'}" role="status">${AppUtil.esc(statusMsg)}</div>` : ''}

            <div class="actions" style="justify-content:space-between; border-top:1px solid var(--border); padding-top:12px;">
              <button type="button" data-voice="prev" ${position === 0 ? 'disabled' : ''}>→ السابق</button>
              <button type="button" class="primary" data-voice="next">${position >= list.length - 1 ? 'ابدأ المجموعة تاني ↻' : 'التالي ←'}</button>
            </div>

            <details class="coach-drawer">
              <summary>لولي الأمر / الأخصائي: تقييم الوضوح أو تسجيل نموذج ماما</summary>
              <div class="stack" style="margin-top:10px">
                <div class="field">
                  <label for="voice-obs-mode">متى سُمعت المحاولة؟</label>
                  <select id="voice-obs-mode" data-voice-mode>
                    ${Object.entries(modes).map(([k, v]) => `<option value="${k}" ${obsMode === k ? 'selected' : ''}>${v}</option>`).join('')}
                  </select>
                </div>
                <p class="muted" style="margin:0">هذه ملاحظة بشرية على وضوح الرسالة وسرعة الكلام؛ التطبيق لا يقيّم مخارج الحروف آليًا.</p>
                <div class="actions">
                  ${Object.entries(labels).map(([k, v]) => `<button type="button" class="${k === 'alone' ? 'ok-btn' : k === 'again' ? 'warn-btn' : 'secondary'}" data-voice="rate" data-val="${k}">${v}</button>`).join('')}
                </div>
                <div class="actions" style="border-top:1px dashed var(--border); padding-top:10px;">
                  <button type="button" data-voice="record" data-kind="model" ${busy && job.kind !== 'model' ? 'disabled' : ''}>
                    ${job?.kind === 'model' ? '■ وقّفي نموذج ماما' : '🎙 سجّلي نموذج ماما باللهجة المصرية'}
                  </button>
                  ${pendingMomModel && pendingMomModel.key === itemKey(item) ? `<button type="button" class="primary" data-voice="save-model">احفظي نموذج ماما</button>` : ''}
                  ${src?.saved || pendingMomModel?.key === itemKey(item) ? `<button type="button" class="ghost" data-voice="del-model">حذف نموذج ماما</button>` : ''}
                </div>
              </div>
            </details>
          </div>
        `}

        <details class="panel">
          <summary><strong>＋ أضيفي كلمة أو جملة مهمة لمعاذ (من المدرسة أو الأخصائي)</strong></summary>
          <form data-voice-add class="stack" style="margin-top:10px">
            <div class="grid-2">
              <div class="field"><label>الكلمة<input name="word" maxlength="50" required placeholder="مثال: شُكرًا"></label></div>
              <div class="field"><label>جملة قصيرة (اختياري)<input name="phrase" maxlength="100" placeholder="مثال: شكرًا على مساعدتك"></label></div>
            </div>
            <div class="field"><label>هدف الأخصائي (اختياري)<input name="target" maxlength="50" placeholder="مثال: صوت الشين أو التهدئة"></label></div>
            <button type="submit" class="primary">أضف للتدريب</button>
          </form>
        </details>
      </div>
    `;
  }

  function paint() {
    const host = document.querySelector('[data-voice-host]');
    if (!host) return;
    const wasOpen = [...host.querySelectorAll('details[open]')].map(d => d.querySelector('summary')?.textContent || '');
    const oldForm = host.querySelector('[data-voice-add]');
    const draft = oldForm ? {
      word: oldForm.elements.word?.value || '',
      phrase: oldForm.elements.phrase?.value || '',
      target: oldForm.elements.target?.value || ''
    } : null;

    host.innerHTML = renderHtml();

    host.querySelectorAll('details').forEach(d => {
      if (wasOpen.includes(d.querySelector('summary')?.textContent || '')) d.open = true;
    });
    const newForm = host.querySelector('[data-voice-add]');
    if (draft && newForm) {
      newForm.elements.word.value = draft.word;
      newForm.elements.phrase.value = draft.phrase;
      newForm.elements.target.value = draft.target;
    }
  }

  function handleClick(btn) {
    const act = btn.dataset.voice;
    if (act === 'group') {
      stopAll();
      group = btn.dataset.val;
      position = 0;
      part = group === 'words' ? 'word' : 'phrase';
      paint();
    } else if (act === 'part') {
      stopAll();
      part = btn.dataset.val;
      paint();
    } else if (act === 'pace') {
      if (paceTimer) { stopPace(); updatePaceHighlight(); }
      else {
        const item = currentItem();
        const chunks = item ? (group === 'words' && part === 'word' ? [item.word] : item.chunks) : [];
        startPacing(chunks.length);
      }
    } else if (act === 'pace-speed') {
      paceSlow = !paceSlow;
      if (paceTimer) runPaceInterval();
      const speedBtn = document.querySelector('[data-voice="pace-speed"]');
      if (speedBtn) speedBtn.textContent = paceSlow ? 'السرعة: هادئة جدًا' : 'السرعة: طبيعية';
      else paint();
    } else if (act === 'play-model') {
      if (obsMode === 'baseline') return;
      const src = getModel(currentItem());
      if (src) playModel(src.source);
    } else if (act === 'record') {
      toggleRecord(btn.dataset.kind);
    } else if (act === 'play-take') {
      if (tempChildTakeUrl) playModel(tempChildTakeUrl);
    } else if (act === 'save-model') {
      saveMomModel();
    } else if (act === 'del-model') {
      deleteMomModel();
    } else if (act === 'del-word') {
      deleteCustomWord(btn.dataset.id);
    } else if (act === 'self-done') {
      markSelfDone();
    } else if (act === 'rate') {
      rateClarity(btn.dataset.val);
    } else if (act === 'prev') {
      stopAll();
      if (position > 0) position--;
      paint();
    } else if (act === 'next') {
      stopAll();
      const len = getList().length;
      position = position >= len - 1 ? 0 : position + 1;
      paint();
    }
  }

  function addCustomWord(form) {
    const fd = new FormData(form);
    const word = String(fd.get('word') || '').trim();
    if (!word) return;
    const phrase = String(fd.get('phrase') || '').trim() || word;
    const target = String(fd.get('target') || '').trim();
    const list = voiceStore().words;
    if (list.length >= 40) return AppUtil.toast('وصلتِ للحد الأقصى للكلمات المضافة (٤٠).');
    list.push({ id: `word-${Date.now()}`, word, phrase, ...(target ? { target } : {}) });
    Store.persist();
    form.reset();
    group = 'custom';
    position = list.length - 1;
    part = 'word';
    statusMsg = 'اتضافت الكلمة بنجاح.';
    statusErr = false;
    paint();
  }

  function setMode(val) {
    if (CommonData.hasKey(modes, val)) {
      obsMode = val;
      paint();
    }
  }

  return { renderHtml, paint, handleClick, addCustomWord, setMode, stopAll, getList };
})();

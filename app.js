'use strict';

const AppUtil = (() => {
  let toastTimer = null;
  let lastSpokenText = '';

  if (globalThis.speechSynthesis?.getVoices) {
    globalThis.speechSynthesis.getVoices();
    globalThis.speechSynthesis.addEventListener?.('voiceschanged', () => {
      globalThis.speechSynthesis.getVoices();
    });
  }

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function toast(msg) {
    const box = document.getElementById('toast');
    if (!box) return;
    clearTimeout(toastTimer);
    box.textContent = msg;
    box.hidden = false;
    toastTimer = setTimeout(() => { box.hidden = true; }, 4000);
  }
  const dateFmt = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeZone: 'Africa/Cairo' });
  const numFmt = new Intl.NumberFormat('ar-EG');
  function formatDate(iso) { return dateFmt.format(new Date(iso)); }
  function num(n) { return numFmt.format(n); }
  function speak(text) {
    if (globalThis.AndroidBridge?.speak) {
      if (globalThis.AndroidBridge.isSpeaking?.() && lastSpokenText === text) {
        globalThis.AndroidBridge.stopSpeak();
        lastSpokenText = '';
        return;
      }
      lastSpokenText = text;
      const ok = globalThis.AndroidBridge.speak(text);
      if (!ok) {
        lastSpokenText = '';
        toast('القراءة الصوتية التلقائية غير مفعّلة للعربية في هذا الهاتف. تقدر تقرأ النص المقسّم بسهولة.');
      }
      return;
    }
    if (!globalThis.speechSynthesis || !globalThis.SpeechSynthesisUtterance) {
      return toast('القراءة الصوتية التلقائية غير متاحة في هذا المتصفح. اقرأ بهدوء أو اطلب من ماما تقرأه.');
    }
    if (speechSynthesis.speaking && lastSpokenText === text) {
      speechSynthesis.cancel();
      lastSpokenText = '';
      return;
    }
    speechSynthesis.cancel();
    const voices = speechSynthesis.getVoices?.() || [];
    const ar = voices.find(v => v.lang.toLowerCase().startsWith('ar'));
    const u = new SpeechSynthesisUtterance(text);
    if (ar) {
      u.voice = ar;
      u.lang = ar.lang;
    } else {
      u.lang = 'ar-EG';
    }
    u.rate = 0.88;
    lastSpokenText = text;
    u.onend = () => { lastSpokenText = ''; };
    u.onerror = ev => {
      lastSpokenText = '';
      if (!['canceled', 'interrupted'].includes(ev.error)) {
        toast('لا يوجد صوت عربي مثبّت على هذا الجهاز. تقدر تقرأ النص المقسّم بسهولة.');
      }
    };
    speechSynthesis.speak(u);
  }
  return { esc, toast, formatDate, num, speak };
})();

(() => {
  let navTab = 'home'; // 'home' | 'labs' | 'progress' | 'parent'
  let activeLab = null;
  let labIndex = 0;
  let baselineMode = false;
  let parentTab = 'today'; // 'today' | 'lessons' | 'report' | 'backup' | 'sources'
  let parentUnlocked = false;
  let calmTimer = null;
  let deferredInstallPrompt = null;
  let installDismissed = false;
  try { installDismissed = sessionStorage.getItem('masar.installDismissed') === '1'; } catch {}

  function isInstalledApp() {
    if (globalThis.AndroidBridge) return true;
    try {
      if (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches)) {
        return true;
      }
    } catch {}
    return navigator.standalone === true;
  }
  function isWebHosted() {
    return location.protocol === 'https:' || location.protocol === 'http:';
  }
  function isIosDevice() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isAndroidDevice() {
    return /android/i.test(navigator.userAgent || '');
  }
  function canShowInstallUi() {
    return isWebHosted() && !isInstalledApp();
  }
  function updateInstallButton() {
    const btn = document.getElementById('install-btn');
    if (btn) btn.hidden = !canShowInstallUi();
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallButton();
    if (navTab === 'home') render();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installDismissed = true;
    AppUtil.toast('تم تثبيت تطبيق «مسار» على جهازك بنجاح!');
    updateInstallButton();
    if (navTab === 'home') render();
  });

  let ui = resetUi();

  function resetUi() {
    return {
      ppcPause: false,
      ppcPlan: false,
      qStep: 0,
      selected: null,
      checked: false,
      hintLevel: 0,
      vocabGroup: 'الكل',
      vocabChecked: {},
      spellingPattern: 'الكل',
      spellRetried: false,
      mathStage: 0,
      mathSel: [null, null, null],
      mathChecked: [false, false, false],
      pragTab: 'pragmatics',
      connPicked: null,
      narRetellDone: false,
      hwChecked: {},
      formValues: {},
      formResult: '',
      formOk: true,
      reviewActive: null,
      reviewShown: false,
      followupId: null,
      followupHelp: false
    };
  }

  function activeTrack() { return Store.getState().active; }
  function isMariam() { return activeTrack() === 'mariam'; }
  function profile() { return Store.current(); }
  function meta() { return isMariam() ? MariamData.profileMeta : MoazData.profileMeta; }

  function navigate(nextTab, labId = null, idx = 0, isBaseline = false, extraUi = null) {
    if (activeLab === 'speech' && labId !== 'speech') VoiceStudio.stopAll();
    globalThis.speechSynthesis?.cancel?.();
    if (navTab === 'parent' && nextTab !== 'parent') parentUnlocked = false;
    navTab = nextTab;
    activeLab = labId;
    labIndex = idx;
    baselineMode = isBaseline;
    ui = resetUi();
    if (extraUi) Object.assign(ui, extraUi);
    render(true);
  }

  function renderHeaderAndNav() {
    const st = Store.getState();
    document.body.dataset.track = st.active;
    document.body.classList.toggle('large', st.large);
    const sizeBtn = document.getElementById('text-size-btn');
    sizeBtn.setAttribute('aria-pressed', String(st.large));
    sizeBtn.textContent = st.large ? 'خط عادي' : 'خط أكبر';
    document.getElementById('track-subtitle').textContent = meta().subtitle;

    document.getElementById('profile-switch').innerHTML = ['mariam', 'moaz'].map(id => `
      <button type="button" data-action="switch-profile" data-id="${id}" aria-pressed="${st.active === id}">
        ${id === 'mariam' ? 'مريم' : 'معاذ'}
      </button>
    `).join('');

    const warn = document.getElementById('storage-warning');
    const msg = Store.getWarning();
    warn.hidden = !msg;
    warn.textContent = msg;
    updateInstallButton();

    const tabs = [
      ['home', '⌂', 'اليوم'],
      ['labs', '◈', 'المختبرات'],
      ['progress', '▤', 'تقدّمي'],
      ['parent', '⚙', 'ولي الأمر']
    ];
    document.getElementById('bottom-nav').innerHTML = tabs.map(([id, ico, label]) => `
      <button type="button" data-action="nav" data-id="${id}" ${navTab === id ? 'aria-current="page"' : ''}>
        <span class="nav-ico" aria-hidden="true">${ico}</span>
        <span>${label}</span>
      </button>
    `).join('');
  }

  function render(scrollTop = false) {
    renderHeaderAndNav();
    const host = document.getElementById('app');
    if (navTab === 'home') host.innerHTML = renderHome();
    else if (navTab === 'labs') host.innerHTML = activeLab ? renderActiveLab() : renderLabsIndex();
    else if (navTab === 'progress') host.innerHTML = renderKidProgress();
    else if (navTab === 'parent') host.innerHTML = renderParentHub();
    if (activeLab === 'speech') VoiceStudio.paint();
    if (scrollTop) {
      window.scrollTo(0, 0);
      document.getElementById('main').focus({ preventScroll: true });
    }
  }

  function nextUnfinished(arr) {
    const done = profile().completedIds;
    const i = arr.findIndex(item => !done.includes(item.id));
    return i >= 0 ? i : 0;
  }

  function nextPragmaticsTarget() {
    const done = profile().completedIds;
    const all = MoazData.pragmaticsCommunityLab;
    const target = all.find(item => !done.includes(item.id)) || all[0];
    const inTab = all.filter(item => item.tab === target.tab);
    return { tab: target.tab, idx: Math.max(0, inTab.findIndex(item => item.id === target.id)) };
  }

  function renderInstallBanner() {
    if (!canShowInstallUi() || installDismissed) return '';
    const ios = isIosDevice();
    const copy = deferredInstallPrompt
      ? 'اضغط «ثبّت التطبيق الآن» ليظهر على الشاشة الرئيسية ويشتغل بدون إنترنت.'
      : ios
        ? 'على الآيفون والأيباد: اضغط زر المشاركة أسفل الشاشة ثم «إضافة إلى الشاشة الرئيسية».'
        : 'تقدر تثبّت الصفحة كتطبيق على الشاشة الرئيسية ليفتح فورًا وبدون إنترنت.';
    const btnLabel = deferredInstallPrompt
      ? 'ثبّت التطبيق الآن'
      : ios
        ? 'عرض خطوات التثبيت'
        : 'طريقة التثبيت';
    const androidApkLink = isAndroidDevice()
      ? '<a class="btn-link secondary" href="./masar-superapp.apk" download="masar-superapp.apk">تحميل ملف أندرويد (APK)</a>'
      : '';
    return `
      <section class="panel install-banner" aria-label="تثبيت التطبيق">
        <div class="install-banner-head">
          <div class="install-banner-copy">
            <strong>ثبّت «مسار» على التليفون</strong>
            <p class="muted">${copy}</p>
          </div>
          <div class="install-banner-actions">
            <button type="button" class="primary" data-action="install-app">${btnLabel}</button>
            ${androidApkLink}
            <button type="button" class="ghost" data-action="dismiss-install">لاحقًا</button>
          </div>
        </div>
      </section>
    `;
  }

  /* ==================== HOME (DAILY 3-STEP SELF-GUIDED FLOW) ==================== */
  function renderHome() {
    const p = profile();
    const m = meta();
    const mar = isMariam();
    const dueReviews = p.reviews.filter(c => Date.parse(c.due) <= Date.now());
    const dueFollowups = p.followups.filter(f => Date.parse(f.due) <= Date.now());
    const pragTarget = mar ? null : nextPragmaticsTarget();

    const dailySteps = mar ? [
      { id: 'mariam-warmup', title: '١ · إحماء ثقة (مسألة خطوة بخطوة)', desc: 'تنشيط التفكير المنطقي بهدوء بدون تسرّع', lab: 'math', idx: nextUnfinished(MariamData.mathLab), tab: '' },
      { id: 'mariam-comp', title: '٢ · مختبر الاستيعاب والفهم', desc: 'رسم توضيحي + كلمات الفصحى بالعامية + أسئلة', lab: 'comprehension', idx: nextUnfinished(MariamData.comprehensionLab), tab: '' },
      { id: 'mariam-vocab', title: '٣ · جسر المفردات أو نمط إملائي واحد', desc: 'تقوية المعرفة العامة وربطها بالمدرسة', lab: 'vocab', idx: 0, tab: '' }
    ] : [
      { id: 'moaz-comp', title: '١ · فهم التعليمات أو تركيب الجمل', desc: 'تنظيم الخطوات والروابط (علشان / بعدين / لكن)', lab: 'listening', idx: nextUnfinished(MoazData.visualComprehension), tab: '' },
      { id: 'moaz-speech', title: '٢ · نطق واضح بسرعة مريحة', desc: 'الدليل البصري للإيقاع مع جملتين من يومك', lab: 'speech', idx: 0, tab: '' },
      { id: 'moaz-life', title: '٣ · مواقف الحياة أو السرد في ٥ صناديق', desc: 'مهارات التواصل، المجتمع، أو جدول اليوم', lab: 'pragmatics', idx: pragTarget.idx, tab: pragTarget.tab }
    ];

    const doneCount = dailySteps.filter(s => Store.isDailyDone(s.id)).length;
    const firstPending = dailySteps.find(s => !Store.isDailyDone(s.id)) || dailySteps[0];
    const doneBadge = doneCount === 3
      ? (mar ? 'أنجزتِ خطوات اليوم بهدوء ✓' : 'أنجزت خطوات اليوم بهدوء ✓')
      : `خطة اليوم الهادئة · ${AppUtil.num(doneCount)} من ٣`;
    const primaryCta = doneCount === 0
      ? (mar ? 'ابدئي بالخطوة الأولى ←' : 'ابدأ بالخطوة الأولى ←')
      : doneCount < 3
        ? (mar ? 'كمّلي الخطوة التالية ←' : 'كمّل الخطوة التالية ←')
        : (mar ? 'اختاري نشاط مراجعة ←' : 'اختَر نشاط مراجعة ←');

    return `
      <section class="hero-card">
        <span class="chip">${doneBadge}</span>
        <h1>أهلًا يا ${m.name}</h1>
        <p>${m.warmNote}</p>
        <div class="actions">
          <button type="button" class="primary" data-action="open-lab" data-lab="${firstPending.lab}" data-idx="${firstPending.idx}" data-pragtab="${firstPending.tab}">
            ${primaryCta}
          </button>
          <button type="button" class="secondary" data-action="nav" data-id="labs">كل المختبرات</button>
        </div>
      </section>

      ${renderInstallBanner()}

      ${dueReviews.length ? `
        <section class="panel" style="border-right:4px solid var(--accent)">
          <div class="actions" style="justify-content:space-between">
            <div>
              <strong>${mar ? `عندك ${AppUtil.num(dueReviews.length)} بطاقة مراجعة جاهزة من دروسك` : `عندك ${AppUtil.num(dueReviews.length)} بطاقة مراجعة جاهزة`}</strong>
              <p class="muted" style="margin:2px 0 0">مراجعة شفهية سريعة بتاخد دقيقتين وتثبّت المعلومة.</p>
            </div>
            <button type="button" class="primary" data-action="open-lab" data-lab="review">${mar ? 'راجعي الآن' : 'راجع الآن'}</button>
          </div>
        </section>
      ` : ''}

      ${dueFollowups.length ? `
        <section class="panel" style="border-right:4px solid var(--ok)">
          <div class="actions" style="justify-content:space-between">
            <div>
              <strong>متابعة سريعة لولي الأمر (دقيقة واحدة)</strong>
              <p class="muted" style="margin:2px 0 0">${AppUtil.esc((mar ? MariamData : MoazData).realWorldChecks[dueFollowups[0].checkId].title)}</p>
            </div>
            <button type="button" class="secondary" data-action="open-followup" data-id="${dueFollowups[0].id}">افتحي المتابعة</button>
          </div>
        </section>
      ` : ''}

      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <h2 style="margin:0; font-size:1.15rem">مسار اليوم (بدون مؤقت ضاغط)</h2>
          <span class="muted">خطوة واحدة في كل مرة</span>
        </div>
        <ol class="route-list">
          ${dailySteps.map((st, idx) => {
            const done = Store.isDailyDone(st.id);
            return `
              <li class="route-step ${done ? 'done' : ''}">
                <div class="route-step-info">
                  <span class="step-num">${done ? '✓' : AppUtil.num(idx + 1)}</span>
                  <div>
                    <strong>${st.title}</strong>
                    <div class="muted" style="font-size:0.88rem">${st.desc}</div>
                  </div>
                </div>
                <button type="button" class="${done ? 'ghost' : 'secondary'}" data-action="open-lab" data-lab="${st.lab}" data-idx="${st.idx}" data-pragtab="${st.tab}">
                  ${done ? 'إعادة' : mar ? 'ابدئي' : 'ابدأ'}
                </button>
              </li>
            `;
          }).join('')}
        </ol>
      </section>

      ${!mar ? `
        <section class="panel">
          <div class="actions" style="justify-content:space-between">
            <div>
              <strong>جدول يومي والخطوة الجاية</strong>
              <p class="muted" style="margin:2px 0 0">الخطوة الجاية المتفق عليها: ${AppUtil.esc(p.nextActivity)}</p>
            </div>
            <button type="button" class="secondary" data-action="open-lab" data-lab="routine">افتح جدولي</button>
          </div>
        </section>
      ` : `
        <section class="panel">
          <div class="actions" style="justify-content:space-between">
            <div>
              <strong>بوابة الواجب الهادئ</strong>
              <p class="muted" style="margin:2px 0 0">قائمة ٣ خطوات تساعدك تبدئي واجب المدرسة من غير لخبطة أو تسرّع.</p>
            </div>
            <button type="button" class="secondary" data-action="open-lab" data-lab="homework">افتحي القائمة</button>
          </div>
        </section>
      `}
    `;
  }

  /* ==================== LABS INDEX ==================== */
  function renderLabsIndex() {
    const mar = isMariam();
    const cards = mar ? [
      ['comprehension', '◈', 'مختبر الاستيعاب بالرسومات', '٨ دروس علوم ودراسات وقراءة مقسّمة مع ترجمة مصطلحات الفصحى للعامية.', `${MariamData.comprehensionLab.length} دروس`],
      ['vocab', '▤', 'جسر المفردات وأسئلة الامتحان', '٢٤ بطاقة بصرية لربط كلمات الكتاب بالمعنى اليومي (بم تفسّر، قارن، استنتج...).', `${MariamData.vocabBridge.length} بطاقة`],
      ['spelling', '✎', 'مختبر الإملاء بنمط واحد', 'التركيز على قاعدة واحدة في المرة (ة/هـ، الهمزات، ى/ي، ال الشمسية، الجذر).', `${MariamData.spellingLab.length} تدريب`],
      ['math', '＋', 'مختبر المسائل المنطقية', 'تفكيك المسألة إلى: المطلوب ← الأرقام ← الرسم البصري ← المراجعة.', `${MariamData.mathLab.length} مسائل`],
      ['homework', '✓', 'بوابة الواجب والمذاكرة الهادئة', 'خطوات عملية لبداية الواجب + عدّاد الأخطاء اللي اكتشفتها بنفسي.', '٣ قوالب'],
      ['review', '↻', 'بطاقات مراجعة دروس المدرسة', 'مراجعة شفهية متباعدة (+١ / +٢ / +٣ أيام) لأي درس تضيفيه ماما.', `${profile().reviews.length} بطاقة`]
    ] : [
      ['listening', '◖', 'مختبر الفهم والتعليمات البصرية', 'تعليمات متتابعة، تغيير الخطط، واكتشاف الكلام العام اللي يحتاج سؤال توضيح.', `${MoazData.visualComprehension.length} مواقف`],
      ['connectors', '⛓', 'باني الجمل بالروابط البصرية', 'ربط الجمل ببطاقات ملونة (علشان، بعدين، لكن، لما، علشان كده).', `${MoazData.connectorLab.length} جملة`],
      ['narrative', '☷', 'السرد المنظم في ٥ صناديق', 'مين · فين · البداية · المشكلة · الحل مع سؤال الفهم والتدريب الشفهي.', `${MoazData.narrativeLab.length} قصص`],
      ['pragmatics', '◇', 'محاكي المواقف الاجتماعية والمجتمع', 'بدء الحوار، المساحة الشخصية، الأمان في الشارع، الشراء، وطلب المساعدة.', `${MoazData.pragmaticsCommunityLab.length} موقف`],
      ['forms', '✎', 'الكتابة العملية والنماذج اليومية', 'بيانات الطوارئ، نموذج نادي، رسائل واتساب واضحة، وقائمة شراء.', `${MoazData.formsLab.length} قوالب`],
      ['speech', '🎙', 'استوديو النطق وسرعة الكلام', 'دليل إيقاع بصري لتهدئة السرعة + ٨ نماذج مصرية + تسجيل مؤقت للمراجعة.', `${MoazData.pacedPhrases.length + speechWords.length} مادة`],
      ['routine', '✓', 'جدولي اليومي والانتقال المنظم', 'توازن بين مهام البيت والهوايات والمشاركة الاجتماعية والاستعداد للخطوة الجاية.', 'يومي'],
      ['review', '↻', 'بطاقات مراجعة الدروس', 'استرجاع أفكار قصيرة من المدرسة بموعد متباعد.', `${profile().reviews.length} بطاقة`]
    ];

    return `
      <div class="page-head">
        <h1>مختبرات ${meta().name}</h1>
        <p>${mar ? 'اختاري المختبر اللي تحبي تشتغلي فيه. كل خطوة مصممة للاستخدام المستقل.' : 'اختَر المختبر اللي تحب تشتغل فيه. كل خطوة مصممة للاستخدام المستقل بمساعدة ذكية عند الحاجة.'}</p>
      </div>
      <div class="grid-3">
        ${cards.map(([id, ico, title, desc, count]) => `
          <article class="lab-card">
            <div>
              <div class="actions" style="justify-content:space-between; margin-bottom:8px;">
                <span class="lab-icon" aria-hidden="true">${ico}</span>
                <span class="chip">${count}</span>
              </div>
              <h3>${title}</h3>
              <p>${desc}</p>
            </div>
            <button type="button" class="secondary" data-action="open-lab" data-lab="${id}">${mar ? 'افتحي المختبر ←' : 'افتح المختبر ←'}</button>
          </article>
        `).join('')}
      </div>
    `;
  }

  /* ==================== ACTIVE LAB ROUTER ==================== */
  function renderActiveLab() {
    const header = `
      <div class="actions screen-only" style="justify-content:space-between">
        <button type="button" class="ghost" data-action="back-labs">→ رجوع للمختبرات</button>
        ${baselineMode ? '<span class="chip warn">وضع ملاحظة البداية: بدون تلميحات في أول محاولة</span>' : ''}
      </div>
    `;
    let body = '';
    if (activeLab === 'comprehension') body = renderMariamComprehension();
    else if (activeLab === 'vocab') body = renderMariamVocab();
    else if (activeLab === 'spelling') body = renderMariamSpelling();
    else if (activeLab === 'math') body = renderMariamMath();
    else if (activeLab === 'homework') body = renderMariamHomework();
    else if (activeLab === 'review') body = renderMariamReview();
    else if (activeLab === 'listening') body = renderMoazListening();
    else if (activeLab === 'connectors') body = renderMoazConnectors();
    else if (activeLab === 'narrative') body = renderMoazNarrative();
    else if (activeLab === 'pragmatics') body = renderMoazPragmatics();
    else if (activeLab === 'forms') body = renderMoazForms();
    else if (activeLab === 'speech') body = renderMoazSpeech();
    else if (activeLab === 'routine') body = renderMoazRoutine();
    return header + body;
  }

  /* ==================== MARIAM LAB 1: COMPREHENSION ==================== */
  function renderMariamComprehension() {
    const list = MariamData.comprehensionLab;
    const item = list[labIndex % list.length];
    const q = item.questions[ui.qStep];
    const ppcReady = baselineMode || (ui.ppcPause && ui.ppcPlan);
    const order = CommonData.shuffledIndices(`${item.id}-q${ui.qStep}`, q.options.length);
    const clueIdx = Number.isInteger(q.clueChunk) ? q.clueChunk : 1;
    const alreadySeeded = profile().reviews.some(r => r.question === item.reviewSeed.question.trim());

    return `
      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <span class="chip">${item.subject} · درس ${AppUtil.num(labIndex + 1)} من ${AppUtil.num(list.length)}</span>
          <button type="button" class="ghost" data-action="speak" data-text="${AppUtil.esc(item.chunks.join(' '))}">🔊 اسمع النص</button>
        </div>
        <h2 style="margin:0">${item.title}</h2>

        ${CommonData.renderDiagram(item.diagram)}

        <div>
          <strong style="font-size:0.95rem">مفتاح الكلمات الصعبة (قبل ما نقرأ):</strong>
          <div class="prewords-grid" style="margin-top:6px">
            ${item.preWords.map(w => `
              <div class="preword-pill">
                <strong>${w.fusha} = ${w.egyptian}</strong>
                <small class="muted">${w.example}</small>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="stack">
          ${item.chunks.map((c, idx) => `<div class="chunk-card ${ui.hintLevel >= 1 && idx === clueIdx ? 'highlight' : ''}">${AppUtil.esc(c)}</div>`).join('')}
        </div>

        <div class="chip ok">${item.questionVerb}</div>
      </section>

      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <strong>سؤال ${AppUtil.num(ui.qStep + 1)} من ${AppUtil.num(item.questions.length)}</strong>
          <span class="muted">${profile().completedIds.includes(item.id) ? 'مُنجز سابقًا ✓' : ''}</span>
        </div>
        <p style="font-weight:700; font-size:1.08rem; margin:0">${q.prompt}</p>

        ${!ppcReady ? `
          <div class="ppc-gate">
            <strong>بوابة الهدوء قبل الاختيار (تمنع التسرّع):</strong>
            <div class="ppc-steps">
              <button type="button" class="ppc-pill ${ui.ppcPause ? 'checked' : ''}" data-action="ppc" data-part="pause">
                ${ui.ppcPause ? '✓ ' : ''}١. توقّف: قرأت السؤال بهدوء
              </button>
              <button type="button" class="ppc-pill ${ui.ppcPlan ? 'checked' : ''}" data-action="ppc" data-part="plan">
                ${ui.ppcPlan ? '✓ ' : ''}٢. خطّط: حدّدت الكلمة المفتاحية
              </button>
            </div>
          </div>
        ` : ''}

        <div class="choices">
          ${order.map(origIdx => {
            const cls = ui.checked
              ? (origIdx === q.answer ? 'correct' : origIdx === ui.selected ? 'incorrect' : '')
              : '';
            return `
              <button type="button" class="choice-btn ${cls}" data-action="pick-choice" data-val="${origIdx}"
                aria-pressed="${ui.selected === origIdx}" ${!ppcReady || ui.checked ? 'disabled' : ''}>
                ${AppUtil.esc(q.options[origIdx])}
              </button>
            `;
          }).join('')}
        </div>

        <div class="actions">
          <button type="button" class="primary" data-action="check-mariam-comp" ${ui.selected === null || ui.checked ? 'disabled' : ''}>تأكيد الإجابة</button>
          ${!baselineMode && !ui.checked ? `
            <button type="button" class="ghost" data-action="hint-up" ${ui.hintLevel >= 2 ? 'disabled' : ''}>
              ${ui.hintLevel === 0 ? 'محتاجة تلميح ١' : ui.hintLevel === 1 ? 'توضيح أكبر (تلميح ٢)' : 'تم عرض التلميحين'}
            </button>
          ` : ''}
          ${ui.checked && ui.selected !== q.answer ? `
            <button type="button" class="warn-btn" data-action="retry-self-caught">اكتشفت خطئي وهجرّب تاني</button>
          ` : ''}
        </div>

        ${!baselineMode && ui.hintLevel >= 1 ? `<div class="feedback-box warn"><strong>تلميح ١:</strong> ${q.hint1}</div>` : ''}
        ${!baselineMode && ui.hintLevel >= 2 ? `<div class="feedback-box warn"><strong>تلميح ٢:</strong> ${q.hint2}</div>` : ''}
        ${ui.checked ? `
          <div class="feedback-box ${ui.selected === q.answer ? 'ok' : 'warn'}">
            <strong>${ui.selected === q.answer ? 'إجابة مضبوطة!' : 'قارني الإجابة:'}</strong> ${q.explanation}
          </div>
          <div class="panel" style="background:var(--surface-soft)">
            <strong>تشغيل الذاكرة:</strong> ${item.selfExplainPrompt}
          </div>
          <div class="actions" style="justify-content:space-between">
            <button type="button" class="secondary" data-action="seed-review" data-id="${item.id}" ${alreadySeeded ? 'disabled' : ''}>
              ${alreadySeeded ? 'تمت الإضافة للمراجعة ✓' : '＋ أضيفيها لمراجعة الدروس'}
            </button>
            ${ui.qStep < item.questions.length - 1
              ? `<button type="button" class="primary" data-action="next-comp-q">السؤال التالي ←</button>`
              : `<button type="button" class="primary" data-action="next-lab-item" data-len="${list.length}">الدرس التالي ←</button>`}
          </div>
        ` : ''}

        <div class="actions" style="justify-content:space-between; border-top:1px solid var(--border); padding-top:10px;">
          <button type="button" class="ghost" data-action="prev-lab-item" ${labIndex === 0 ? 'disabled' : ''}>→ الدرس السابق</button>
          <button type="button" class="ghost" data-action="next-lab-item" data-len="${list.length}">تخطّي لدرس آخر ←</button>
        </div>
      </section>
    `;
  }

  /* ==================== MARIAM LAB 2: VOCABULARY BRIDGE ==================== */
  function renderMariamVocab() {
    const groups = ['الكل', 'أسئلة الامتحان', 'علوم', 'دراسات', 'مفردات عامة'];
    const filtered = MariamData.vocabBridge.filter(v => ui.vocabGroup === 'الكل' || v.group === ui.vocabGroup);
    const mastered = profile().vocabMastered;

    return `
      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <div>
            <h2 style="margin:0">جسر المفردات (فصحى ↔ عامية)</h2>
            <p class="muted" style="margin:2px 0 0">أتقنتِ ${AppUtil.num(mastered.length)} من ${AppUtil.num(MariamData.vocabBridge.length)} كلمة أساسية</p>
          </div>
        </div>
        <div class="tabs">
          ${groups.map(g => `<button type="button" data-action="vocab-group" data-val="${g}" aria-pressed="${ui.vocabGroup === g}">${g}</button>`).join('')}
        </div>
      </section>
      <div class="grid-2">
        ${filtered.map(card => {
          const picked = ui.vocabChecked[card.id];
          const isMastered = mastered.includes(card.id);
          const order = CommonData.shuffledIndices(card.id, card.checkOpts.length);
          return `
            <article class="panel stack">
              <div class="actions" style="justify-content:space-between">
                <span class="chip">${card.group}</span>
                ${isMastered ? '<span class="chip ok">متقَنة ✓</span>' : ''}
              </div>
              <h3 style="margin:0; color:var(--accent-strong); font-size:1.2rem">${card.fusha}</h3>
              <div class="preword-pill">
                <strong>يعني بالعامية: ${card.egyptian}</strong>
                <small class="muted">${card.example}</small>
              </div>
              <div>
                <p style="font-weight:700; margin:0 0 8px">${card.checkQ}</p>
                <div class="choices">
                  ${order.map(origIdx => `
                    <button type="button" class="choice-btn ${picked !== undefined ? (origIdx === card.ans ? 'correct' : origIdx === picked ? 'incorrect' : '') : ''}"
                      data-action="vocab-pick" data-id="${card.id}" data-val="${origIdx}" ${picked !== undefined ? 'disabled' : ''}>
                      ${AppUtil.esc(card.checkOpts[origIdx])}
                    </button>
                  `).join('')}
                </div>
                ${picked !== undefined ? `
                  <div class="feedback-box ${picked === card.ans ? 'ok' : 'warn'}" style="margin-top:8px">
                    ${picked === card.ans ? 'أحسنتِ! المعنى ثبت.' : `المعنى الصح موضّح بالأخضر: «${card.checkOpts[card.ans]}».`}
                  </div>
                  ${picked !== card.ans ? `<button type="button" class="warn-btn" style="margin-top:6px" data-action="vocab-retry" data-id="${card.id}">جرّبي تاني</button>` : ''}
                ` : ''}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  /* ==================== MARIAM LAB 3: SINGLE-PATTERN SPELLING ==================== */
  function renderMariamSpelling() {
    const patterns = ['الكل', ...new Set(MariamData.spellingLab.map(s => s.pattern))];
    const list = MariamData.spellingLab.filter(s => ui.spellingPattern === 'الكل' || s.pattern === ui.spellingPattern);
    const item = list[labIndex % list.length];
    const order = CommonData.shuffledIndices(item.id, item.options.length);

    return `
      <section class="panel stack">
        <h2 style="margin:0">مختبر الإملاء بنمط واحد في المرة</h2>
        <p class="muted" style="margin:0">تذكّري: فهم الفكرة شيء، وضبط الإملاء شيء مستقل بنبنيه قاعدة قاعدة.</p>
        <div class="tabs">
          ${patterns.map(pt => `<button type="button" data-action="spell-pattern" data-val="${pt}" aria-pressed="${ui.spellingPattern === pt}">${pt}</button>`).join('')}
        </div>
      </section>

      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <span class="chip">${item.pattern}</span>
          <span class="muted">${AppUtil.num((labIndex % list.length) + 1)} من ${AppUtil.num(list.length)}</span>
        </div>
        ${!baselineMode ? `<div class="preword-pill"><strong>القاعدة الذهبية:</strong> ${item.rule}</div>` : ''}
        <p style="font-size:1.18rem; font-weight:700; margin:4px 0">${item.sentence}</p>
        <div class="choices">
          ${order.map(origIdx => `
            <button type="button" class="choice-btn ${ui.checked ? (origIdx === item.answer ? 'correct' : origIdx === ui.selected ? 'incorrect' : '') : ''}"
              data-action="pick-choice" data-val="${origIdx}" aria-pressed="${ui.selected === origIdx}" ${ui.checked ? 'disabled' : ''}>
              ${AppUtil.esc(item.options[origIdx])}
            </button>
          `).join('')}
        </div>
        <div class="actions">
          <button type="button" class="primary" data-action="check-spelling" ${ui.selected === null || ui.checked ? 'disabled' : ''}>تأكيد الإجابة</button>
          ${!baselineMode && !ui.checked ? `<button type="button" class="ghost" data-action="hint-up" ${ui.hintLevel >= 1 ? 'disabled' : ''}>تلميح القاعدة</button>` : ''}
          ${ui.checked && ui.selected !== item.answer ? `<button type="button" class="warn-btn" data-action="spell-retry">جرّبي تاني</button>` : ''}
        </div>
        ${!baselineMode && ui.hintLevel >= 1 ? `<div class="feedback-box warn">${item.hint}</div>` : ''}
        ${ui.checked ? `
          <div class="feedback-box ${ui.selected === item.answer ? 'ok' : 'warn'}">
            ${ui.selected === item.answer ? `أحسنتِ! الكلمة الصحيحة: «${item.target}».` : `الكلمة الصحيحة هي «${item.target}». (${item.hint})`}
          </div>
        ` : ''}
        <div class="actions" style="justify-content:space-between">
          <button type="button" class="ghost" data-action="prev-lab-item" ${labIndex === 0 ? 'disabled' : ''}>→ السابق</button>
          <button type="button" class="primary" data-action="next-lab-item" data-len="${list.length}">التدريب التالي ←</button>
        </div>
      </section>
    `;
  }

  /* ==================== MARIAM LAB 4: SCAFFOLDED MATH ==================== */
  function renderMathPad(item) {
    if (item.padMode === 'groups') {
      const groups = Array.from({ length: item.padGroups }, (_, g) => `
        <div class="math-group-box">
          ${Array.from({ length: item.padGroupSize }, (__, u) => `<span class="counter-unit">${g * item.padGroupSize + u + 1}</span>`).join('')}
        </div>
      `).join('');
      return `
        <div>
          <small class="muted">مسودة بصرية (${AppUtil.esc(item.padLabel)}):</small>
          <div class="math-group-pad" style="margin-top:6px">${groups}</div>
        </div>
      `;
    }
    if (item.padMode === 'add') {
      const a = Math.min(item.padA || 0, 30);
      const b = Math.min(item.padB || 0, 25);
      return `
        <div>
          <small class="muted">مسودة بصرية (${AppUtil.esc(item.padLabel)}):</small>
          <div class="counter-pad" style="margin-top:6px">
            ${Array.from({ length: a }, (_, i) => `<span class="counter-unit">${i + 1}</span>`).join('')}
            ${Array.from({ length: b }, (_, i) => `<span class="counter-unit alt">+${i + 1}</span>`).join('')}
          </div>
        </div>
      `;
    }
    const total = Math.min(item.padTotal || 0, 50);
    const used = Math.min(item.padUsed || 0, total);
    return `
      <div>
        <small class="muted">مسودة بصرية (${AppUtil.num(total)} مطروح منها ${AppUtil.num(used)}):</small>
        <div class="counter-pad" style="margin-top:6px">
          ${Array.from({ length: total }, (_, i) => `<span class="counter-unit ${i >= total - used ? 'crossed' : ''}">${i + 1}</span>`).join('')}
        </div>
      </div>
    `;
  }

  function renderMariamMath() {
    const list = MariamData.mathLab;
    const item = list[labIndex % list.length];
    const steps = [
      { step: 0, title: 'الخطوة ١: أفهم المطلوب', q: item.goalPrompt, opts: item.goalOpts, ans: item.goalAns, hint: 'اقرئي آخر جملة في السؤال: بتسأل عن إيه؟' },
      { step: 1, title: 'الخطوة ٢: أختار العملية', q: item.opPrompt, opts: item.opOpts, ans: item.opAns, hint: 'بصّي على المسودة البصرية: بنجمع ولا بنطرح ولا بنقسّم لمجموعات؟' },
      { step: 2, title: 'الخطوة ٣: أحسب وأراجع', q: item.ansPrompt, opts: item.ansOpts, ans: item.ansIdx, hint: 'راجعي العملية اللي اخترتيها واحسبيها بهدوء.' }
    ];

    return `
      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <span class="chip ok">نقطة قوّتك: التفكير الرياضي · مسألة ${AppUtil.num(labIndex + 1)} من ${AppUtil.num(list.length)}</span>
          <button type="button" class="ghost" data-action="speak" data-text="${AppUtil.esc(item.story)}">🔊 اسمع المسألة</button>
        </div>
        <h2 style="margin:0">${item.title}</h2>
        <div class="chunk-card">${item.story}</div>
        ${renderMathPad(item)}
      </section>

      <section class="panel stack">
        ${steps.map(st => {
          if (ui.mathStage < st.step) return '';
          const sel = ui.mathSel[st.step];
          const chk = ui.mathChecked[st.step];
          const wrong = chk && sel !== st.ans;
          const order = CommonData.shuffledIndices(`${item.id}-s${st.step}`, st.opts.length);
          return `
            <div class="panel" style="background:${chk && sel === st.ans ? 'var(--ok-soft)' : 'var(--surface-soft)'}">
              <strong>${st.title}</strong>
              <p style="margin:4px 0 8px; font-weight:700">${st.q}</p>
              <div class="choices">
                ${order.map(origIdx => `
                  <button type="button" class="choice-btn ${chk ? (origIdx === st.ans ? 'correct' : origIdx === sel ? 'incorrect' : '') : ''}"
                    data-action="math-pick" data-step="${st.step}" data-val="${origIdx}" aria-pressed="${sel === origIdx}" ${chk ? 'disabled' : ''}>
                    ${AppUtil.esc(st.opts[origIdx])}
                  </button>
                `).join('')}
              </div>
              ${!chk ? `<div class="actions" style="margin-top:8px"><button type="button" class="primary" data-action="math-check" data-step="${st.step}" ${sel === null ? 'disabled' : ''}>تأكيد الخطوة</button></div>` : ''}
              ${wrong ? `
                <div class="feedback-box warn" style="margin-top:8px">${st.hint}</div>
                <div class="actions" style="margin-top:8px">
                  <button type="button" class="warn-btn" data-action="math-retry" data-step="${st.step}">جرّبي الخطوة تاني</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}

        ${ui.mathChecked[2] && ui.mathSel[2] === item.ansIdx ? `
          <div class="feedback-box ok"><strong>${item.checkNote}</strong></div>
        ` : ''}

        <div class="actions" style="justify-content:space-between">
          <button type="button" class="ghost" data-action="prev-lab-item" ${labIndex === 0 ? 'disabled' : ''}>→ المسألة السابقة</button>
          <button type="button" class="primary" data-action="next-lab-item" data-len="${list.length}">المسألة التالية ←</button>
        </div>
      </section>
    `;
  }

  /* ==================== MARIAM LAB 5: HOMEWORK GATE ==================== */
  function renderMariamHomework() {
    return `
      <section class="panel stack">
        <h2 style="margin:0">بوابة الواجب الهادئ + اكتشاف الأخطاء بنفسي</h2>
        <p class="muted" style="margin:0">كل مرة تراجعي إجابتك وتكتشفي غلطة وتصلّحيها قبل التسليم، ده نجاح كبير مش غلطة!</p>
        <div class="actions">
          <button type="button" class="ok-btn" data-action="add-self-caught">✓ راجعت واجبي واكتشفت خطأ وصلّحته بنفسي (${AppUtil.num(profile().selfCaughtCount)})</button>
          <button type="button" class="ghost" data-action="reset-hw-checks">تصفير العلامات</button>
        </div>
      </section>
      <div class="grid-3">
        ${MariamData.homeworkTemplates.map(t => `
          <section class="panel stack">
            <h3 style="margin:0">${t.title}</h3>
            <div class="stack">
              ${t.steps.map((s, i) => {
                const key = `${t.id}-${i}`;
                return `
                  <label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer">
                    <input type="checkbox" data-action="hw-check" data-key="${key}" ${ui.hwChecked[key] ? 'checked' : ''} style="width:20px; height:20px; margin-top:4px">
                    <span>${AppUtil.num(i + 1)}. ${s}</span>
                  </label>
                `;
              }).join('')}
            </div>
          </section>
        `).join('')}
      </div>
    `;
  }

  /* ==================== SHARED: SPACED RETRIEVAL REVIEW ==================== */
  function renderMariamReview() {
    const mar = isMariam();
    const cards = [...profile().reviews].sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
    if (ui.reviewActive) {
      const card = cards.find(c => c.id === ui.reviewActive);
      if (!card) { ui.reviewActive = null; return renderMariamReview(); }
      return `
        <section class="panel stack">
          <span class="chip">${AppUtil.esc(card.subject)}</span>
          <h2 style="margin:0">${AppUtil.esc(card.question)}</h2>
          <p class="muted">${mar ? 'حاولي تقولي الإجابة بصوتك في سرك أو لماما قبل ما تظهري الإجابة.' : 'حاول تقول الإجابة بصوتك أو لماما قبل ما تظهر الإجابة.'}</p>
          <div class="actions">
            <button type="button" class="ghost" data-action="speak" data-text="${AppUtil.esc(card.question)}">🔊 اسمع السؤال</button>
            <button type="button" class="ghost" data-action="review-back">رجوع للبطاقات</button>
          </div>
          ${!ui.reviewShown ? `
            <button type="button" class="primary" data-action="review-reveal">${mar ? 'أظهري الإجابة' : 'أظهر الإجابة'}</button>
          ` : `
            <div class="preword-pill"><strong>الإجابة:</strong><p class="preserve" style="margin:4px 0 0">${AppUtil.esc(card.answer)}</p></div>
            <p style="font-weight:700; margin:0">${mar ? 'قدرتي تفتكريها إزاي قبل ما تشوفي الإجابة؟' : 'قدرت تفتكرها إزاي قبل ما تشوف الإجابة؟'}</p>
            <div class="actions">
              <button type="button" class="ok-btn" data-action="review-rate" data-id="${card.id}" data-val="independent">${mar ? 'افتكرتها بنفسي' : 'افتكرتها بنفسي'} (+٣ أيام)</button>
              <button type="button" class="secondary" data-action="review-rate" data-id="${card.id}" data-val="hint">احتجت تلميحًا (+٢ يوم)</button>
              <button type="button" class="warn-btn" data-action="review-rate" data-id="${card.id}" data-val="model">احتجت أراجعها (+١ يوم)</button>
            </div>
          `}
        </section>
      `;
    }

    return `
      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <div>
            <h2 style="margin:0">بطاقات مراجعة الدروس</h2>
            <p class="muted" style="margin:2px 0 0">البطاقات الجاهزة تظهر فوق تلقائيًا.</p>
          </div>
          <button type="button" class="secondary" data-action="go-parent-lessons">＋ أضيفي بطاقة من درس اليوم</button>
        </div>
        ${!cards.length ? `<p class="muted">لسّه مفيش بطاقات. تقدري تضيفي بطاقة من أدوات ولي الأمر.</p>` : cards.map(c => {
          const due = Date.parse(c.due) <= Date.now();
          return `
            <div class="route-step ${due ? '' : 'done'}">
              <div>
                <span class="chip ${due ? 'warn' : 'ok'}">${AppUtil.esc(c.subject)} · ${due ? 'متاحة الآن' : AppUtil.formatDate(c.due)}</span>
                <p style="margin:6px 0 0; font-weight:700">${AppUtil.esc(c.question)}</p>
              </div>
              <div class="actions">
                <button type="button" class="primary" data-action="review-open" data-id="${c.id}">راجع</button>
                <button type="button" class="ghost" data-action="review-del" data-id="${c.id}">حذف</button>
              </div>
            </div>
          `;
        }).join('')}
      </section>
    `;
  }

  /* ==================== MOAZ LAB 1: VISUAL COMPREHENSION ==================== */
  function renderMoazListening() {
    const list = MoazData.visualComprehension;
    const item = list[labIndex % list.length];
    const q = item.questions[ui.qStep % item.questions.length];
    const order = CommonData.shuffledIndices(`${item.id}-q${ui.qStep}`, q.options.length);

    return `
      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <span class="chip">${item.category} · ${AppUtil.num(labIndex + 1)} من ${AppUtil.num(list.length)}</span>
          <button type="button" class="ghost" data-action="speak" data-text="${AppUtil.esc(item.situation)}">🔊 اسمع الموقف</button>
        </div>
        <h2 style="margin:0">${item.title}</h2>
        ${CommonData.renderDiagram(item.diagram)}
        <div class="chunk-card">${item.situation}</div>
      </section>

      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <strong>سؤال ${AppUtil.num(ui.qStep + 1)} من ${AppUtil.num(item.questions.length)}</strong>
          <span class="muted">${profile().completedIds.includes(item.id) ? 'مُنجز سابقًا ✓' : ''}</span>
        </div>
        <p style="font-weight:700; font-size:1.08rem; margin:0">${q.prompt}</p>
        <div class="choices">
          ${order.map(origIdx => `
            <button type="button" class="choice-btn ${ui.checked ? (origIdx === q.answer ? 'correct' : origIdx === ui.selected ? 'incorrect' : '') : ''}"
              data-action="pick-choice" data-val="${origIdx}" aria-pressed="${ui.selected === origIdx}" ${ui.checked ? 'disabled' : ''}>
              ${AppUtil.esc(q.options[origIdx])}
            </button>
          `).join('')}
        </div>
        <div class="actions">
          <button type="button" class="primary" data-action="check-moaz-comp" ${ui.selected === null || ui.checked ? 'disabled' : ''}>تأكيد الإجابة</button>
          ${!baselineMode && !ui.checked ? `<button type="button" class="ghost" data-action="hint-up" ${ui.hintLevel >= 1 ? 'disabled' : ''}>تلميح بسيط</button>` : ''}
          ${ui.checked && ui.selected !== q.answer ? `<button type="button" class="warn-btn" data-action="moaz-comp-retry">جرّب تاني</button>` : ''}
        </div>
        ${!baselineMode && ui.hintLevel >= 1 ? `<div class="feedback-box warn">${q.hint}</div>` : ''}
        ${ui.checked ? `
          <div class="feedback-box ${ui.selected === q.answer ? 'ok' : 'warn'}">${q.explanation}</div>
          ${ui.qStep < item.questions.length - 1
            ? `<button type="button" class="primary" data-action="next-comp-q">السؤال التالي ←</button>`
            : ''}
        ` : ''}
        <div class="actions" style="justify-content:space-between">
          <button type="button" class="ghost" data-action="prev-lab-item" ${labIndex === 0 ? 'disabled' : ''}>→ السابق</button>
          <button type="button" class="primary" data-action="next-lab-item" data-len="${list.length}">الموقف التالي ←</button>
        </div>
      </section>
    `;
  }

  /* ==================== MOAZ LAB 2: VISUAL CONNECTOR BUILDER ==================== */
  function renderMoazConnectors() {
    const list = MoazData.connectorLab;
    const item = list[labIndex % list.length];
    const choices = [
      { text: item.end, good: true },
      { text: item.wrongEnds[0], good: false },
      { text: item.wrongEnds[1], good: false }
    ].sort((a, b) => a.text.localeCompare(b.text, 'ar'));

    return `
      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <span class="chip">${item.connector} · ${AppUtil.num(labIndex + 1)} من ${AppUtil.num(list.length)}</span>
          <span class="muted">ركّب الجملة المنطقية</span>
        </div>
        <h2 style="margin:0">كمّل الجملة بالجزء الصح</h2>
        <div class="sentence-slots">
          <span class="tile-part role-start">${item.start}</span>
          <span class="tile-part role-conn">${item.conn}</span>
          <span class="tile-part role-end">${ui.connPicked !== null ? choices[ui.connPicked].text : '... اختَر التكملة'}</span>
        </div>

        <div class="choices">
          ${choices.map((c, idx) => `
            <button type="button" class="choice-btn ${ui.connPicked !== null ? (c.good ? 'correct' : idx === ui.connPicked ? 'incorrect' : '') : ''}"
              data-action="conn-pick" data-val="${idx}" data-good="${c.good}" ${ui.connPicked !== null ? 'disabled' : ''}>
              ${AppUtil.esc(c.text)}
            </button>
          `).join('')}
        </div>

        ${ui.connPicked !== null ? `
          <div class="feedback-box ${choices[ui.connPicked].good ? 'ok' : 'warn'}">
            <strong>${choices[ui.connPicked].good ? 'جملة مترابطة وممتازة!' : 'جرّب تقرأ التكملة الصح:'}</strong> ${item.explain}
          </div>
          <div class="actions">
            <button type="button" class="secondary" data-action="speak" data-text="${AppUtil.esc(`${item.start} ${item.conn} ${item.end}`)}">🔊 اسمع الجملة الكاملة</button>
            <button type="button" class="ghost" data-action="conn-retry">جرّب تاني</button>
          </div>
        ` : ''}

        <div class="actions" style="justify-content:space-between">
          <button type="button" class="ghost" data-action="prev-lab-item" ${labIndex === 0 ? 'disabled' : ''}>→ الجملة السابقة</button>
          <button type="button" class="primary" data-action="next-lab-item" data-len="${list.length}">الجملة التالية ←</button>
        </div>
      </section>
    `;
  }

  /* ==================== MOAZ LAB 3: 5-BOX NARRATIVE STORYBOARD ==================== */
  function renderMoazNarrative() {
    const list = MoazData.narrativeLab;
    const item = list[labIndex % list.length];
    const b = item.boxes;
    const order = CommonData.shuffledIndices(item.id, item.causeOpts.length);

    return `
      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <span class="chip">قصة ${AppUtil.num(labIndex + 1)} من ${AppUtil.num(list.length)}</span>
          <button type="button" class="ghost" data-action="speak" data-text="${AppUtil.esc(`${b.start} ${b.problem} ${b.solution}`)}">🔊 اسمع القصة</button>
        </div>
        <h2 style="margin:0">${item.title}</h2>
        <div class="story-boxes">
          <div class="story-box"><small>١ · مين؟</small>${b.who}</div>
          <div class="story-box"><small>٢ · فين؟</small>${b.where}</div>
          <div class="story-box"><small>٣ · البداية</small>${b.start}</div>
          <div class="story-box" style="background:var(--warn-soft)"><small>٤ · المشكلة</small>${b.problem}</div>
          <div class="story-box" style="background:var(--ok-soft)"><small>٥ · الحل</small>${b.solution}</div>
        </div>
      </section>

      <section class="panel stack">
        <p style="font-weight:700; margin:0">${item.causeQ}</p>
        <div class="choices">
          ${order.map(origIdx => `
            <button type="button" class="choice-btn ${ui.checked ? (origIdx === item.causeAns ? 'correct' : origIdx === ui.selected ? 'incorrect' : '') : ''}"
              data-action="pick-choice" data-val="${origIdx}" aria-pressed="${ui.selected === origIdx}" ${ui.checked ? 'disabled' : ''}>
              ${AppUtil.esc(item.causeOpts[origIdx])}
            </button>
          `).join('')}
        </div>
        <div class="actions">
          <button type="button" class="primary" data-action="check-moaz-nar" ${ui.selected === null || ui.checked ? 'disabled' : ''}>تأكيد الإجابة</button>
          ${ui.checked && ui.selected !== item.causeAns ? `<button type="button" class="warn-btn" data-action="moaz-nar-retry">جرّب تاني</button>` : ''}
        </div>
        ${ui.checked ? `
          <div class="feedback-box ${ui.selected === item.causeAns ? 'ok' : 'warn'}">
            <strong>الخطوة الشفهية:</strong> ${item.retellTip}
          </div>
          <div class="actions">
            <button type="button" class="ok-btn" data-action="nar-retell" ${ui.narRetellDone ? 'disabled' : ''}>
              ${ui.narRetellDone ? 'تم تسجيل الحكي بالبيت ✓' : '✓ حكيتها بالترتيب لشخص في البيت'}
            </button>
          </div>
        ` : ''}
        <div class="actions" style="justify-content:space-between">
          <button type="button" class="ghost" data-action="prev-lab-item" ${labIndex === 0 ? 'disabled' : ''}>→ القصة السابقة</button>
          <button type="button" class="primary" data-action="next-lab-item" data-len="${list.length}">القصة التالية ←</button>
        </div>
      </section>
    `;
  }

  /* ==================== MOAZ LAB 4: PRAGMATICS & COMMUNITY SAFETY ==================== */
  function renderMoazPragmatics() {
    const filtered = MoazData.pragmaticsCommunityLab.filter(x => x.tab === ui.pragTab);
    const item = filtered[labIndex % filtered.length];
    const order = CommonData.shuffledIndices(item.id, item.choices.length);

    return `
      <section class="panel stack">
        <h2 style="margin:0">محاكي المواقف الاجتماعية والمجتمع</h2>
        <div class="tabs">
          <button type="button" data-action="prag-tab" data-val="pragmatics" aria-pressed="${ui.pragTab === 'pragmatics'}">تواصل مع الناس والأصحاب</button>
          <button type="button" data-action="prag-tab" data-val="community" aria-pressed="${ui.pragTab === 'community'}">المجتمع والأمان والفلوس</button>
        </div>
      </section>

      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <span class="chip">${ui.pragTab === 'pragmatics' ? 'موقف اجتماعي' : 'موقف مجتمعي وأمان'} · ${AppUtil.num((labIndex % filtered.length) + 1)} من ${AppUtil.num(filtered.length)}</span>
          <button type="button" class="ghost" data-action="speak" data-text="${AppUtil.esc(item.scenario)}">🔊 اسمع الموقف</button>
        </div>
        <h3 style="margin:0; font-size:1.2rem">${item.title}</h3>
        ${item.diagram ? CommonData.renderDiagram(item.diagram) : ''}
        <div class="chunk-card">${item.scenario}</div>

        <p style="font-weight:700; margin:0">أحسن تصرّف تعمله هنا إيه؟</p>
        <div class="choices">
          ${order.map(origIdx => {
            const c = item.choices[origIdx];
            return `
              <button type="button" class="choice-btn ${ui.checked ? (c.good ? 'correct' : origIdx === ui.selected ? 'incorrect' : '') : ''}"
                data-action="pick-choice" data-val="${origIdx}" aria-pressed="${ui.selected === origIdx}" ${ui.checked ? 'disabled' : ''}>
                ${AppUtil.esc(c.text)}
              </button>
            `;
          }).join('')}
        </div>
        <div class="actions">
          <button type="button" class="primary" data-action="check-moaz-prag" ${ui.selected === null || ui.checked ? 'disabled' : ''}>شوف النتيجة</button>
          ${ui.checked && !item.choices[ui.selected].good ? `<button type="button" class="warn-btn" data-action="moaz-prag-retry">جرّب اختيار تاني</button>` : ''}
        </div>
        ${ui.checked ? `
          <div class="feedback-box ${item.choices[ui.selected].good ? 'ok' : 'warn'}">
            ${item.choices[ui.selected].feedback}
          </div>
          <div class="preword-pill"><strong>جملة عملية تتدرب تقولها بصوت واضح:</strong> ${item.sayPrompt}</div>
        ` : ''}
        <div class="actions" style="justify-content:space-between">
          <button type="button" class="ghost" data-action="prev-lab-item" ${labIndex === 0 ? 'disabled' : ''}>→ الموقف السابق</button>
          <button type="button" class="primary" data-action="next-lab-item" data-len="${filtered.length}">الموقف التالي ←</button>
        </div>
      </section>
    `;
  }

  /* ==================== MOAZ LAB 5: FUNCTIONAL WRITING & FORMS ==================== */
  function renderMoazForms() {
    const list = MoazData.formsLab;
    const item = list[labIndex % list.length];

    return `
      <section class="panel stack">
        <div class="actions" style="justify-content:space-between">
          <span class="chip">مهارة كتابة عملية · ${AppUtil.num(labIndex + 1)} من ${AppUtil.num(list.length)}</span>
          <span class="muted">كل الكتابة للتدريب على جهازك فقط</span>
        </div>
        <h2 style="margin:0">${item.title}</h2>
        <p class="muted" style="margin:0">${item.desc}</p>

        ${item.kind === 'form' ? `
          <form data-action="submit-form-lab" class="stack">
            ${item.fields.map(f => `
              <div class="field">
                <label>${f.label}</label>
                <input name="${f.name}" value="${AppUtil.esc(ui.formValues[f.name] || '')}" placeholder="${f.placeholder}" ${f.required ? 'required' : ''}>
              </div>
            `).join('')}
            <div class="actions">
              <button type="submit" class="primary">مراجعة النموذج</button>
              <button type="button" class="ghost" data-action="clear-form-lab">مسح البيانات بعد التدريب</button>
            </div>
          </form>
        ` : item.kind === 'message' ? `
          <div class="preword-pill"><strong>عناصر الرسالة الواضحة:</strong> ${item.checklist.join(' · ')}</div>
          <form data-action="submit-msg-lab" class="stack">
            <div class="field">
              <label>اكتب رسالتك هنا</label>
              <textarea name="msgText" placeholder="مثال: ${item.sample}">${AppUtil.esc(ui.formValues.msgText || '')}</textarea>
            </div>
            <div class="actions">
              <button type="submit" class="primary">راجع وضوح الرسالة</button>
              <button type="button" class="secondary" data-action="fill-msg-sample" data-sample="${AppUtil.esc(item.sample)}">اعرض مثالًا جاهزًا</button>
            </div>
          </form>
        ` : `
          <form data-action="submit-list-lab" class="stack">
            ${Array.from({ length: item.itemsCount }, (_, i) => `
              <div class="field"><label>طلب ${AppUtil.num(i + 1)}</label><input name="item${i}" value="${AppUtil.esc(ui.formValues[`item${i}`] || '')}" placeholder="${i === 0 ? item.placeholder : 'اكتب طلبًا قصيرًا'}"></div>
            `).join('')}
            <div class="actions">
              <button type="submit" class="primary">حفظ تدريب القائمة</button>
              <button type="button" class="ghost" data-action="clear-form-lab">مسح القائمة</button>
            </div>
          </form>
        `}

        ${ui.formResult ? `<div class="feedback-box ${ui.formOk ? 'ok' : 'warn'}">${AppUtil.esc(ui.formResult)}</div>` : ''}

        <div class="actions" style="justify-content:space-between">
          <button type="button" class="ghost" data-action="prev-lab-item" ${labIndex === 0 ? 'disabled' : ''}>→ النموذج السابق</button>
          <button type="button" class="primary" data-action="next-lab-item" data-len="${list.length}">النموذج التالي ←</button>
        </div>
      </section>
    `;
  }

  /* ==================== MOAZ LAB 6: SPEECH & VISUAL RATE-PACING ==================== */
  function renderMoazSpeech() {
    return `
      <section class="panel stack">
        <h2 style="margin:0">استوديو وضوح النطق وتنظيم سرعة الكلام</h2>
        <p class="muted" style="margin:0">لما نقسّم الجملة على ٢ أو ٣ وقفات قصيرة، الكلام بيبقى أهدى وأوضح لكل الناس.</p>
      </section>
      <div data-voice-host></div>
    `;
  }

  /* ==================== MOAZ LAB 7: DAILY ROUTINE & TRANSITIONS ==================== */
  function renderMoazRoutine() {
    const p = profile();
    return `
      <section class="panel stack">
        <h2 style="margin:0">جدولي اليومي والانتقال للخطوة الجاية</h2>
        ${CommonData.renderDiagram('daily-plan')}
        <div class="stack">
          ${p.routine.map(r => `
            <label class="route-step ${r.done ? 'done' : ''}" style="cursor:pointer">
              <span style="display:flex; align-items:center; gap:10px">
                <input type="checkbox" data-action="toggle-routine" data-id="${r.id}" ${r.done ? 'checked' : ''} style="width:22px; height:22px">
                <span><strong>${AppUtil.esc(r.label)}</strong><br><small class="muted">${AppUtil.esc(r.group)}</small></span>
              </span>
              <span class="chip ${r.done ? 'ok' : ''}">${r.done ? 'تم ✓' : 'منتظر'}</span>
            </label>
          `).join('')}
        </div>

        <form data-action="save-next-activity" class="panel stack" style="background:var(--surface-soft)">
          <label for="next-act-input"><strong>التجهيز للانتقال (ماذا سأفعل بعد ما أخلص ده؟):</strong></label>
          <input id="next-act-input" name="nextAct" value="${AppUtil.esc(p.nextActivity)}" maxlength="120">
          <div class="actions">
            <button type="submit" class="primary">تثبيت الخطوة الجاية</button>
            <button type="button" class="ghost" data-action="reset-routine">تصفير علامات اليوم لبكرة</button>
          </div>
        </form>
      </section>
    `;
  }

  /* ==================== KID PROGRESS VIEW ==================== */
  function renderKidProgress() {
    const p = profile();
    const mar = isMariam();
    const logs = p.logs;
    const indep = logs.filter(l => l.support === 'independent').length;
    const achieved = logs.filter(l => l.outcome === 'achieved').length;
    const recent = [...logs].reverse().slice(0, 8);

    return `
      <div class="page-head">
        <h1>تقدّم ${meta().name}</h1>
        <p>كل خطوة هادئة ومحاولة مستقلة بتبني مهارة حقيقية ليومك.</p>
      </div>
      <div class="stat-row">
        <div class="stat-card"><strong>${AppUtil.num(p.completedIds.length)}</strong><small>مهام وتدريبات منجزة</small></div>
        <div class="stat-card"><strong>${AppUtil.num(indep)}</strong><small>محاولات باستقلال</small></div>
        <div class="stat-card"><strong>${AppUtil.num(achieved)}</strong><small>أهداف تحققت</small></div>
        ${mar
          ? `<div class="stat-card"><strong>${AppUtil.num(p.selfCaughtCount)}</strong><small>أخطاء اكتشفتها بنفسي</small></div>`
          : `<div class="stat-card"><strong>${AppUtil.num(p.routine.filter(r => r.done).length)}</strong><small>مهام يومية متعلّمة</small></div>`}
      </div>

      <section class="panel stack">
        <h2 style="margin:0; font-size:1.1rem">آخر الأنشطة المسجّلة</h2>
        ${!recent.length ? `<p class="muted">${mar ? 'لسّه مفيش محاولات مسجلة. ابدئي من خطوة اليوم وهيظهر هنا كل إنجاز.' : 'لسّه مفيش محاولات مسجلة. ابدأ من خطوة اليوم وهيظهر هنا كل إنجاز.'}</p>` : `
          <div class="stack">
            ${recent.map(l => `
              <div class="route-step">
                <div>
                  <strong>${AppUtil.esc(l.title)}</strong>
                  <div class="muted" style="font-size:0.86rem">${AppUtil.formatDate(l.date)} · ${CommonData.modeNames[l.mode]}</div>
                </div>
                <span class="chip ${l.outcome === 'achieved' ? 'ok' : ''}">${CommonData.supportLabel(l.support, activeTrack())}</span>
              </div>
            `).join('')}
          </div>
        `}
      </section>
    `;
  }

  /* ==================== 5-MINUTE PARENT / COACH HUB ==================== */
  function renderParentHub() {
    const st = Store.getState();
    if (st.parentPin && !parentUnlocked) {
      return `
        <section class="panel stack" style="max-width:440px; margin:20px auto;">
          <h1 style="margin:0">ركن ولي الأمر</h1>
          <p class="muted">أدخلي رمز ولي الأمر المكوّن من ٤ أرقام.</p>
          <form data-action="unlock-pin" class="stack">
            <input type="password" name="pin" inputmode="numeric" maxlength="4" required placeholder="****">
            <button type="submit" class="primary">فتح</button>
          </form>
        </section>
      `;
    }

    const tabs = [
      ['today', 'ملخص ٥ دقائق والمتابعة'],
      ['lessons', 'دروس المدرسة والأهداف'],
      ['report', 'تقرير المختص والمدرسة'],
      ['backup', 'الحفظ والنقل والخصوصية'],
      ['sources', 'المراجع والحدود الطبية']
    ];

    return `
      <div class="page-head">
        <div class="actions" style="justify-content:space-between">
          <div>
            <h1>أدوات ولي الأمر · ${meta().name}</h1>
            <p>مصممة تاخد ٥ دقائق فقط لمتابعة الاستقلال والربط مع المدرسة والأخصائي.</p>
          </div>
          ${st.parentPin ? `<button type="button" class="ghost screen-only" data-action="lock-parent">🔒 قفل الركن</button>` : ''}
        </div>
      </div>
      <div class="tabs screen-only">
        ${tabs.map(([id, label]) => `<button type="button" data-action="parent-tab" data-val="${id}" aria-pressed="${parentTab === id}">${label}</button>`).join('')}
      </div>
      ${parentTab === 'today' ? renderParentToday()
        : parentTab === 'lessons' ? renderParentLessons()
        : parentTab === 'report' ? renderParentReport()
        : parentTab === 'backup' ? renderParentBackup()
        : renderParentSources()}
    `;
  }

  function childSnapshotCard(id, label) {
    const st = Store.getState().data[id];
    const today = Store.todayKey();
    const stepsToday = st.dailyDone.date === today ? st.dailyDone.steps.length : 0;
    const indepToday = st.logs.filter(l => l.date.slice(0, 10) === today && l.support === 'independent').length;
    const dueRev = st.reviews.filter(r => Date.parse(r.due) <= Date.now()).length;
    const dueFol = st.followups.filter(f => Date.parse(f.due) <= Date.now()).length;
    return `
      <div class="preword-pill">
        <strong>${label} · خطوات اليوم: ${AppUtil.num(stepsToday)} من ٣</strong>
        <small class="muted">محاولات مستقلة مسجّلة اليوم: ${AppUtil.num(indepToday)} · بطاقات مراجعة جاهزة: ${AppUtil.num(dueRev)} · متابعات بيتية: ${AppUtil.num(dueFol)}</small>
      </div>
    `;
  }

  function renderParentToday() {
    const p = profile();
    const checks = isMariam() ? MariamData.realWorldChecks : MoazData.realWorldChecks;
    const activeCheck = ui.followupId ? p.followups.find(f => f.id === ui.followupId) : null;

    if (activeCheck) {
      const def = checks[activeCheck.checkId];
      return `
        <section class="panel stack">
          <span class="chip ok">متابعة في الحياة اليومية (خارج الشاشة)</span>
          <h2 style="margin:0">${def.title}</h2>
          <p><strong>المطلوب:</strong> ${def.action}</p>
          <div class="preword-pill"><strong>معيار الملاحظة:</strong> ${def.criterion}</div>
          ${ui.followupHelp ? `<div class="feedback-box warn"><strong>تلميح واحد تجرّبيه:</strong> ${def.cue}</div>` : ''}
          <div class="actions">
            ${!ui.followupHelp ? `
              <button type="button" class="ok-btn" data-action="followup-rate" data-val="independent">${isMariam() ? 'نفّذتها باستقلال' : 'نفّذها باستقلال'}</button>
              <button type="button" class="secondary" data-action="followup-help">احتاج تلميحًا واحدًا</button>
            ` : `
              <button type="button" class="primary" data-action="followup-rate" data-val="hint">نجح بعد التلميح</button>
              <button type="button" class="warn-btn" data-action="followup-rate" data-val="retry">نحتاج تدريب إضافي</button>
            `}
            <button type="button" class="ghost" data-action="followup-defer">الموقف ما حصلش · أجّليها لبكرة</button>
          </div>
        </section>
      `;
    }

    const firstBaselineLab = isMariam() ? 'comprehension' : 'listening';
    return `
      <section class="panel stack">
        <h2 style="margin:0; font-size:1.1rem">نظرة سريعة على الطفلين (٥ ثوانٍ)</h2>
        <div class="grid-2">
          ${childSnapshotCard('mariam', 'مريم (١١٫٥ سنة)')}
          ${childSnapshotCard('moaz', 'معاذ (١٥ سنة)')}
        </div>
      </section>

      <div class="grid-2">
        <section class="panel stack">
          <h2 style="margin:0; font-size:1.1rem">توجيه سريع لمسار ${meta().name}</h2>
          <p class="muted" style="margin:0">${meta().parentStart}</p>
          <div class="actions">
            <button type="button" class="secondary" data-action="start-baseline" data-lab="${firstBaselineLab}">
              بدء ملاحظة خط البداية (بدون تلميحات)
            </button>
          </div>
        </section>

        <section class="panel stack">
          <h2 style="margin:0; font-size:1.1rem">تجهيز متابعة لبكرة في البيت أو المدرسة</h2>
          <p class="muted" style="margin:0">اختاري موقفًا طبيعيًا تجرّبيه بكرة، وهتلاقيه مستنيكي في شاشة اليوم من غير أي ضغط.</p>
          <div class="stack">
            ${Object.entries(checks).map(([id, chk]) => {
              const queued = p.followups.find(f => f.checkId === id);
              return `
                <div class="route-step">
                  <span>${chk.title}</span>
                  ${queued
                    ? `<button type="button" class="secondary" data-action="open-followup" data-id="${queued.id}">افتحي الآن</button>`
                    : `<button type="button" class="ghost" data-action="schedule-followup" data-id="${id}">احفظيها لبكرة</button>`}
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;
  }

  function renderParentLessons() {
    const p = profile();
    return `
      <div class="grid-2">
        <section class="panel stack">
          <h2 style="margin:0">إضافة سؤال سريع من درس المدرسة (٣٠ ثانية)</h2>
          <form data-action="add-review-card" class="stack">
            <div class="field"><label>المادة</label><input name="subject" required placeholder="مثال: علوم / دراسات"></div>
            <div class="field"><label>السؤال بفكرة واحدة</label><textarea name="question" required placeholder="مثال: بم تفسّر تكوّن قطرات الماء؟"></textarea></div>
            <div class="field"><label>الإجابة البسيطة</label><textarea name="answer" required placeholder="اكتبي المعنى البسيط اللي تحبي يفتكره"></textarea></div>
            <button type="submit" class="primary">أضيفي للمراجعة المتباعدة</button>
          </form>
        </section>

        <section class="panel stack">
          <h2 style="margin:0">أهداف الأسرة والمختص لـ ${meta().name}</h2>
          <p class="muted" style="margin:0">${meta().schoolGuide}</p>
          <form data-action="save-goals" class="stack">
            <div class="field">
              <label>٢–٣ أهداف واضحة يمكن ملاحظتها في اليوم</label>
              <textarea name="goals" maxlength="1500" placeholder="مثال: يوضح طلبه بتفصيلة لما المستمع يسأله...">${AppUtil.esc(p.goals)}</textarea>
            </div>
            <button type="submit" class="primary">حفظ الأهداف</button>
          </form>
        </section>
      </div>
    `;
  }

  function renderParentReport() {
    const p = profile();
    const tr = activeTrack();
    const logs = p.logs.filter(l => l.support !== 'unrated' || l.outcome !== 'unrated');
    const mods = [...new Set(logs.map(l => l.module))];
    const modLabels = {
      comprehension: 'الاستيعاب والفهم', vocab: 'جسر المفردات', spelling: 'الإملاء والكتابة', math: 'الحساب المنطقي',
      homework: 'تنظيم الواجب', listening: 'فهم التعليمات', connectors: 'الروابط اللغوية', narrative: 'السرد القصصي',
      pragmatics: 'المهارات الاجتماعية', community: 'المجتمع والأمان', forms: 'الكتابة العملية', speech: 'وضوح النطق والسرعة', routine: 'الروتين اليومي'
    };
    const cell = log => log ? `${CommonData.supportLabel(log.support, tr)} · ${CommonData.outcomeNames[log.outcome]}<br><small class="muted">${AppUtil.formatDate(log.date)} (${CommonData.contextNames[log.context]})</small>` : '—';

    return `
      <section class="panel stack">
        <div class="actions screen-only" style="justify-content:space-between">
          <div>
            <h2 style="margin:0">ملخص المتابعة للمختص أو المدرسة — ${meta().name}</h2>
            <p class="muted" style="margin:2px 0 0">يفصل هذا التقرير بين خط البداية، التدريب الموجّه، والتطبيق الواقعي.</p>
          </div>
          <button type="button" class="primary" data-action="print-report">🖨 طباعة / حفظ PDF</button>
        </div>

        ${p.goals ? `<div class="preword-pill"><strong>الأهداف المتفق عليها:</strong><p class="preserve" style="margin:4px 0 0">${AppUtil.esc(p.goals)}</p></div>` : ''}

        ${!mods.length ? `<p class="muted">لا توجد محاولات مسجلة بعد لهذا المسار.</p>` : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>المهارة</th><th>خط البداية (أول محاولة)</th><th>آخر تدريب موجّه</th><th>آخر تطبيق في الواقع</th></tr></thead>
              <tbody>
                ${mods.map(m => {
                  const arr = logs.filter(l => l.module === m);
                  return `<tr>
                    <th scope="row">${modLabels[m] || m}</th>
                    <td>${cell(arr.find(l => l.mode === 'baseline'))}</td>
                    <td>${cell(CommonData.findLastItem(arr, l => l.mode === 'practice'))}</td>
                    <td>${cell(CommonData.findLastItem(arr, l => l.mode === 'transfer'))}</td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}

        <div class="feedback-box warn">
          <strong>توصيات فحص مباشر مهمّة للمتابعة بأقل تكلفة (مستشفى جامعي / عيادة تأمين / مختص):</strong>
          <ul style="margin:6px 0 0; padding-right:18px">
            <li>فحص سمع ونظر روتيني للتأكد من عدم وجود أي عائق حسي يؤثر على الاستيعاب.</li>
            <li>لمريم: تقييم مباشر للقراءة والتهجئة والإملاء (لتحديد صعوبات القراءة/الكتابة بدقة لأن اختبار الذكاء وحده لا يكفي).</li>
            <li>لمعاذ: استماع مباشر من أخصائي تخاطب لتسمية الأصوات المستهدفة وفحص طلاقة/سرعة الكلام.</li>
          </ul>
        </div>
      </section>
    `;
  }

  function renderParentBackup() {
    const st = Store.getState();
    return `
      <div class="grid-2">
        <section class="panel stack">
          <h2 style="margin:0">نسخة احتياطية كاملة (مريم + معاذ)</h2>
          <p class="muted" style="margin:0">كل البيانات محفوظة على هذا الجهاز فقط. صدّري نسخة عند التحديث أو النقل بين الموبايل والأيباد والكمبيوتر.</p>
          <button type="button" class="primary" data-action="export-backup">تصدير نسخة احتياطية الآن (JSON)</button>

          <form data-action="import-backup" class="stack" style="border-top:1px solid var(--border); padding-top:12px">
            <div class="field">
              <label for="restore-input">استرجاع نسخة (يدعم سوبر آب أو مسار ٦ نوفمبر السابق)</label>
              <input id="restore-input" type="file" name="file" accept=".json,application/json" required>
            </div>
            <button type="submit" class="secondary">تحقّقي واسترجعي النسخة</button>
          </form>
        </section>

        <section class="panel stack">
          <h2 style="margin:0">قفل اختياري لركن ولي الأمر</h2>
          <p class="muted" style="margin:0">لو تحبي ركن ولي الأمر يفتح برقم سري (٤ أرقام) اكتبِيه هنا، أو سيبيه فاضي للفتح السريع.</p>
          <form data-action="set-pin" class="stack">
            <input type="text" name="pin" inputmode="numeric" maxlength="4" pattern="\\d{0,4}" value="${AppUtil.esc(st.parentPin)}" placeholder="٤ أرقام أو اتركيه فارغًا لإلغاء القفل">
            <button type="submit" class="secondary">حفظ إعداد القفل</button>
          </form>
        </section>
      </div>
    `;
  }

  function renderParentSources() {
    return `
      <section class="panel stack">
        <h2 style="margin:0">المراجع السريرية وحدود التطبيق</h2>
        <p class="muted">هذا التطبيق أداة تدريب وتوثيق منزلية مبنية على إرشادات دولية محكمة، ولا يُعد بديلًا عن التشخيص الطبي المباشر. تسجيلات الطفل الصوتية مؤقتة ولا تُحفظ على الجهاز.</p>
        <div class="stack">
          ${CommonData.evidenceSources.map(s => `
            <div class="preword-pill">
              <strong><a href="${s.url}" target="_blank" rel="noopener noreferrer">${AppUtil.esc(s.title)}</a></strong>
              <small class="muted">${AppUtil.esc(s.note)}</small>
            </div>
          `).join('')}
        </div>
        <small class="muted">التسجيلات المصرية الصوتية المدمجة بصوت السيدة بنجر من Wikimedia Lingua Libre برخصة CC0 وتعمل بدون إنترنت.</small>
      </section>
    `;
  }

  /* ==================== CALM BREATHING MODAL ==================== */
  function openCalmDialog() {
    const dlg = document.getElementById('dialog-host');
    document.getElementById('dialog-title').textContent = 'وقفة هدوء وتركيز (٣٠ ثانية)';
    document.getElementById('dialog-body').innerHTML = `
      <div class="breath-wrap">
        <div id="breath-orb" class="breath-circle inhale">شهيق بهدوء</div>
        <p class="muted" id="breath-note">خد نفس عميق ٤ ثواني... وبعدين طلّعه براحة ٤ ثواني.</p>
        <button type="button" class="primary" data-action="close-dialog">رجوع للتدريب وأنا أهدى</button>
      </div>
    `;
    dlg.showModal();
    clearInterval(calmTimer);
    let inhale = true;
    calmTimer = setInterval(() => {
      const orb = document.getElementById('breath-orb');
      if (!orb) return clearInterval(calmTimer);
      inhale = !inhale;
      orb.classList.toggle('inhale', inhale);
      orb.classList.toggle('exhale', !inhale);
      orb.textContent = inhale ? 'شهيق بهدوء' : 'زفير ببطء';
    }, 4000);
  }

  function openInstallGuideDialog() {
    const dlg = document.getElementById('dialog-host');
    const isPlainLanHttp = location.protocol === 'http:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1';
    document.getElementById('dialog-title').textContent = 'تثبيت «مسار» على التليفون بدون إنترنت';
    document.getElementById('dialog-body').innerHTML = `
      <div class="stack">
        <div class="install-guide-section">
          <h3>أندرويد (Google Chrome / Edge)</h3>
          <ol class="install-steps">
            <li><span class="step-num">١</span><span>افتح قائمة المتصفح (النقاط الثلاث <strong>⋮</strong> بالأعلى).</span></li>
            <li><span class="step-num">٢</span><span>اختر <strong>«تثبيت التطبيق»</strong> أو <strong>«الإضافة إلى الشاشة الرئيسية»</strong>.</span></li>
            <li><span class="step-num">٣</span><span>اضغط <strong>«تثبيت»</strong> لتظهر أيقونة «مسار» مع برامج التليفون وتعمل بدون إنترنت.</span></li>
          </ol>
          <div class="actions">
            <a class="btn-link secondary" href="./masar-superapp.apk" download="masar-superapp.apk">أو حمّل تطبيق الأندرويد مباشرة (APK)</a>
          </div>
        </div>
        <div class="install-guide-section">
          <h3>آيفون وأيباد (Safari)</h3>
          <ol class="install-steps">
            <li><span class="step-num">١</span><span>اضغط زر <strong>المشاركة</strong> (المربع الذي يخرج منه سهم لأعلى).</span></li>
            <li><span class="step-num">٢</span><span>اسحب للأسفل واختر <strong>«إضافة إلى الشاشة الرئيسية» (Add to Home Screen)</strong>.</span></li>
            <li><span class="step-num">٣</span><span>اضغط <strong>«إضافة»</strong> بالأعلى.</span></li>
          </ol>
        </div>
        ${isPlainLanHttp ? '<p class="muted" style="margin:0">ملاحظة: فتح الصفحة من رابط إنترنت آمن (<span class="ltr">https://</span>) يفعّل زر التثبيت المباشر والميكروفون تلقائيًا على الموبايل.</p>' : ''}
        <div class="actions">
          <button type="button" class="primary" data-action="close-dialog">فهمت</button>
        </div>
      </div>
    `;
    dlg.showModal();
  }

  async function handleInstallAction() {
    if (deferredInstallPrompt) {
      const promptRef = deferredInstallPrompt;
      try {
        await promptRef.prompt();
        const choice = await promptRef.userChoice;
        if (choice && choice.outcome === 'accepted') {
          deferredInstallPrompt = null;
          installDismissed = true;
          AppUtil.toast('جاري تثبيت «مسار» على الشاشة الرئيسية...');
          updateInstallButton();
          render();
        }
      } catch {
        openInstallGuideDialog();
      }
      return;
    }
    openInstallGuideDialog();
  }

  document.getElementById('dialog-host')?.addEventListener('close', () => {
    clearInterval(calmTimer);
    calmTimer = null;
  });
  document.getElementById('dialog-host')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) e.currentTarget.close();
  });

  /* ==================== GLOBAL EVENT HANDLERS ==================== */
  document.addEventListener('click', e => {
    const voiceBtn = e.target.closest('[data-voice]');
    if (voiceBtn) return VoiceStudio.handleClick(voiceBtn);

    const btn = e.target.closest('[data-action], #text-size-btn');
    if (!btn) return;
    if (btn.id === 'text-size-btn') {
      Store.getState().large = !Store.getState().large;
      Store.persist();
      return render();
    }

    const act = btn.dataset.action;
    if (act === 'switch-profile') {
      if (activeLab === 'speech') VoiceStudio.stopAll();
      parentUnlocked = false;
      Store.getState().active = btn.dataset.id;
      Store.persist();
      navigate('home');
    } else if (act === 'nav') {
      navigate(btn.dataset.id);
    } else if (act === 'open-lab') {
      const extra = btn.dataset.pragtab ? { pragTab: btn.dataset.pragtab } : null;
      navigate('labs', btn.dataset.lab, Number(btn.dataset.idx || 0), false, extra);
    } else if (act === 'back-labs') {
      navigate('labs');
    } else if (act === 'open-calm') {
      openCalmDialog();
    } else if (act === 'install-app') {
      handleInstallAction();
    } else if (act === 'dismiss-install') {
      installDismissed = true;
      try { sessionStorage.setItem('masar.installDismissed', '1'); } catch {}
      render();
    } else if (act === 'close-dialog') {
      clearInterval(calmTimer);
      document.getElementById('dialog-host').close();
    } else if (act === 'speak') {
      AppUtil.speak(btn.dataset.text);
    } else if (act === 'ppc') {
      if (btn.dataset.part === 'pause') ui.ppcPause = true;
      if (btn.dataset.part === 'plan') ui.ppcPlan = true;
      render();
    } else if (act === 'pick-choice') {
      ui.selected = Number(btn.dataset.val);
      render();
    } else if (act === 'hint-up') {
      ui.hintLevel = Math.min(2, ui.hintLevel + 1);
      render();
    } else if (act === 'retry-self-caught') {
      profile().selfCaughtCount++;
      ui.selected = null;
      ui.checked = false;
      Store.persist();
      AppUtil.toast('ممتاز! اكتشاف الخطأ ومراجعته بنفسك نجاح حقيقي.');
      render();
    } else if (act === 'check-mariam-comp') {
      const item = MariamData.comprehensionLab[labIndex % MariamData.comprehensionLab.length];
      const q = item.questions[ui.qStep];
      ui.checked = true;
      const ok = ui.selected === q.answer;
      Store.addLog({
        module: 'comprehension', activity: item.id, title: item.title,
        mode: baselineMode ? 'baseline' : 'practice',
        support: baselineMode ? (ok ? 'independent' : 'unrated') : ui.hintLevel === 0 ? 'independent' : ui.hintLevel === 1 ? 'hint' : 'model',
        outcome: ok ? 'achieved' : 'retry', context: 'home', note: q.prompt
      });
      if (ok && ui.qStep === item.questions.length - 1) {
        Store.markCompleted(item.id);
        Store.markDailyStep('mariam-comp');
      }
      render();
    } else if (act === 'next-comp-q') {
      ui.qStep++;
      ui.selected = null;
      ui.checked = false;
      ui.hintLevel = 0;
      ui.ppcPause = false;
      ui.ppcPlan = false;
      render();
    } else if (act === 'seed-review') {
      const item = MariamData.comprehensionLab.find(x => x.id === btn.dataset.id);
      if (item) {
        Store.addReviewCard(item.reviewSeed.subject, item.reviewSeed.question, item.reviewSeed.answer);
        AppUtil.toast('اتضافت لبطاقات مراجعة الدروس.');
        render();
      }
    } else if (act === 'vocab-group') {
      ui.vocabGroup = btn.dataset.val;
      render();
    } else if (act === 'vocab-pick') {
      const card = MariamData.vocabBridge.find(v => v.id === btn.dataset.id);
      const val = Number(btn.dataset.val);
      ui.vocabChecked[card.id] = val;
      if (val === card.ans && !profile().vocabMastered.includes(card.id)) {
        profile().vocabMastered.push(card.id);
        Store.markDailyStep('mariam-vocab');
        Store.addLog({ module: 'vocab', activity: card.id, title: `مفردات: ${card.fusha}`, mode: 'practice', support: 'independent', outcome: 'achieved', context: 'home' });
      }
      render();
    } else if (act === 'vocab-retry') {
      delete ui.vocabChecked[btn.dataset.id];
      render();
    } else if (act === 'spell-pattern') {
      ui.spellingPattern = btn.dataset.val;
      labIndex = 0;
      ui = { ...resetUi(), spellingPattern: btn.dataset.val };
      render();
    } else if (act === 'spell-retry') {
      ui.selected = null;
      ui.checked = false;
      ui.spellRetried = true;
      render();
    } else if (act === 'check-spelling') {
      const list = MariamData.spellingLab.filter(s => ui.spellingPattern === 'الكل' || s.pattern === ui.spellingPattern);
      const item = list[labIndex % list.length];
      ui.checked = true;
      const ok = ui.selected === item.answer;
      if (ok && ui.spellRetried) profile().selfCaughtCount++;
      Store.addLog({
        module: 'spelling', activity: item.id, title: `إملاء: ${item.target}`,
        mode: baselineMode ? 'baseline' : 'practice',
        support: ui.hintLevel > 0 ? 'hint' : 'independent',
        outcome: ok ? 'achieved' : 'retry', context: 'home'
      });
      if (ok) { Store.markCompleted(item.id); Store.markDailyStep('mariam-vocab'); }
      render();
    } else if (act === 'math-pick') {
      ui.mathSel[Number(btn.dataset.step)] = Number(btn.dataset.val);
      render();
    } else if (act === 'math-retry') {
      const st = Number(btn.dataset.step);
      ui.mathSel[st] = null;
      ui.mathChecked[st] = false;
      render();
    } else if (act === 'math-check') {
      const st = Number(btn.dataset.step);
      const item = MariamData.mathLab[labIndex % MariamData.mathLab.length];
      const ansArr = [item.goalAns, item.opAns, item.ansIdx];
      ui.mathChecked[st] = true;
      if (ui.mathSel[st] === ansArr[st] && st < 2) ui.mathStage = st + 1;
      if (st === 2) {
        const ok = ui.mathSel[2] === item.ansIdx;
        Store.addLog({ module: 'math', activity: item.id, title: `مسألة: ${item.title}`, mode: 'practice', support: 'independent', outcome: ok ? 'achieved' : 'retry', context: 'home' });
        if (ok) { Store.markCompleted(item.id); Store.markDailyStep('mariam-warmup'); }
      }
      render();
    } else if (act === 'add-self-caught') {
      profile().selfCaughtCount++;
      Store.addLog({ module: 'homework', activity: 'self-caught', title: 'مراجعة ذاتية واكتشاف خطأ', mode: 'practice', support: 'independent', outcome: 'achieved', context: 'home' });
      AppUtil.toast('برافو! مسجّل في إنجازاتك.');
      render();
    } else if (act === 'reset-hw-checks') {
      ui.hwChecked = {};
      render();
    } else if (act === 'go-parent-lessons') {
      parentTab = 'lessons';
      navigate('parent');
    } else if (act === 'review-open') {
      ui.reviewActive = btn.dataset.id;
      ui.reviewShown = false;
      render();
    } else if (act === 'review-back') {
      ui.reviewActive = null;
      render();
    } else if (act === 'review-reveal') {
      ui.reviewShown = true;
      render();
    } else if (act === 'review-rate') {
      const card = profile().reviews.find(c => c.id === btn.dataset.id);
      const val = btn.dataset.val;
      if (card) {
        const days = val === 'independent' ? 3 : val === 'hint' ? 2 : 1;
        card.due = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
        Store.addLog({ module: 'comprehension', activity: card.id, title: `مراجعة درس: ${card.question.slice(0, 80)}`, mode: 'practice', support: val, outcome: val === 'independent' ? 'achieved' : 'partial', context: 'home' });
        ui.reviewActive = null;
        AppUtil.toast(`المراجعة الجاية بعد ${AppUtil.num(days)} أيام.`);
        render();
      }
    } else if (act === 'review-del') {
      profile().reviews = profile().reviews.filter(c => c.id !== btn.dataset.id);
      Store.persist();
      render();
    } else if (act === 'check-moaz-comp') {
      const item = MoazData.visualComprehension[labIndex % MoazData.visualComprehension.length];
      const q = item.questions[ui.qStep % item.questions.length];
      ui.checked = true;
      const ok = ui.selected === q.answer;
      Store.addLog({ module: 'listening', activity: item.id, title: item.title, mode: baselineMode ? 'baseline' : 'practice', support: ui.hintLevel ? 'hint' : 'independent', outcome: ok ? 'achieved' : 'retry', context: 'home' });
      if (ok && ui.qStep === item.questions.length - 1) {
        Store.markCompleted(item.id);
        Store.markDailyStep('moaz-comp');
      }
      render();
    } else if (act === 'moaz-comp-retry') {
      ui.selected = null;
      ui.checked = false;
      render();
    } else if (act === 'conn-pick') {
      const item = MoazData.connectorLab[labIndex % MoazData.connectorLab.length];
      ui.connPicked = Number(btn.dataset.val);
      const good = btn.dataset.good === 'true';
      Store.addLog({ module: 'connectors', activity: item.id, title: `رابط (${item.conn}): ${item.start}`, mode: 'practice', support: 'independent', outcome: good ? 'achieved' : 'retry', context: 'home' });
      if (good) { Store.markCompleted(item.id); Store.markDailyStep('moaz-comp'); }
      render();
    } else if (act === 'conn-retry') {
      ui.connPicked = null;
      render();
    } else if (act === 'check-moaz-nar') {
      const item = MoazData.narrativeLab[labIndex % MoazData.narrativeLab.length];
      ui.checked = true;
      const ok = ui.selected === item.causeAns;
      Store.addLog({ module: 'narrative', activity: item.id, title: `سرد: ${item.title}`, mode: 'practice', support: 'independent', outcome: ok ? 'achieved' : 'partial', context: 'home' });
      if (ok) { Store.markCompleted(item.id); Store.markDailyStep('moaz-life'); }
      render();
    } else if (act === 'moaz-nar-retry') {
      ui.selected = null;
      ui.checked = false;
      render();
    } else if (act === 'nar-retell') {
      if (ui.narRetellDone) return;
      ui.narRetellDone = true;
      Store.addLog({ module: 'narrative', activity: 'retell-home', title: 'حكي القصة بالترتيب لشخص في البيت', mode: 'transfer', support: 'independent', outcome: 'achieved', context: 'home' });
      AppUtil.toast('ممتاز! اتسجّلت في التقدّم.');
      render();
    } else if (act === 'prag-tab') {
      ui = { ...resetUi(), pragTab: btn.dataset.val };
      labIndex = 0;
      render();
    } else if (act === 'check-moaz-prag') {
      const filtered = MoazData.pragmaticsCommunityLab.filter(x => x.tab === ui.pragTab);
      const item = filtered[labIndex % filtered.length];
      ui.checked = true;
      const good = item.choices[ui.selected].good;
      Store.addLog({ module: ui.pragTab, activity: item.id, title: item.title, mode: 'practice', support: 'independent', outcome: good ? 'achieved' : 'retry', context: ui.pragTab === 'community' ? 'community' : 'home' });
      if (good) { Store.markCompleted(item.id); Store.markDailyStep('moaz-life'); }
      render();
    } else if (act === 'moaz-prag-retry') {
      ui.selected = null;
      ui.checked = false;
      render();
    } else if (act === 'clear-form-lab') {
      ui.formValues = {};
      ui.formResult = 'تم مسح البيانات من الشاشة.';
      ui.formOk = true;
      render();
    } else if (act === 'fill-msg-sample') {
      ui.formValues.msgText = btn.dataset.sample;
      render();
    } else if (act === 'reset-routine') {
      profile().routine.forEach(r => { r.done = false; });
      Store.persist();
      render();
    } else if (act === 'prev-lab-item') {
      if (labIndex > 0) labIndex--;
      ui = { ...resetUi(), vocabGroup: ui.vocabGroup, spellingPattern: ui.spellingPattern, pragTab: ui.pragTab };
      render(true);
    } else if (act === 'next-lab-item') {
      const len = Number(btn.dataset.len || 1);
      labIndex = (labIndex + 1) % len;
      ui = { ...resetUi(), vocabGroup: ui.vocabGroup, spellingPattern: ui.spellingPattern, pragTab: ui.pragTab };
      render(true);
    } else if (act === 'parent-tab') {
      parentTab = btn.dataset.val;
      render();
    } else if (act === 'lock-parent') {
      parentUnlocked = false;
      render();
    } else if (act === 'start-baseline') {
      navigate('labs', btn.dataset.lab, 0, true);
    } else if (act === 'schedule-followup') {
      if (Store.scheduleFollowup(btn.dataset.id)) AppUtil.toast('اتحفظت المتابعة لبكرة في شاشة اليوم.');
      render();
    } else if (act === 'open-followup') {
      navTab = 'parent';
      parentTab = 'today';
      ui.followupId = btn.dataset.id;
      ui.followupHelp = false;
      render(true);
    } else if (act === 'followup-help') {
      ui.followupHelp = true;
      render();
    } else if (act === 'followup-defer') {
      const f = profile().followups.find(x => x.id === ui.followupId);
      if (f) {
        f.due = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        Store.persist();
      }
      ui.followupId = null;
      AppUtil.toast('اتأجلت لبكرة من غير تسجيل أي نتيجة سلبية.');
      render();
    } else if (act === 'followup-rate') {
      const f = profile().followups.find(x => x.id === ui.followupId);
      if (f) {
        const checks = isMariam() ? MariamData.realWorldChecks : MoazData.realWorldChecks;
        const def = checks[f.checkId];
        const v = btn.dataset.val;
        Store.addLog({
          module: def.module, activity: `${f.checkId}-transfer`, title: def.title,
          mode: 'transfer', support: v === 'independent' ? 'independent' : 'hint',
          outcome: v === 'retry' ? 'retry' : 'achieved', context: 'home'
        });
        profile().followups = profile().followups.filter(x => x.id !== f.id);
        Store.persist();
        ui.followupId = null;
        AppUtil.toast('اتسجلت المتابعة الواقعية.');
        render();
      }
    } else if (act === 'print-report') {
      if (globalThis.AndroidBridge?.printReport) {
        globalThis.AndroidBridge.printReport();
      } else {
        window.print();
      }
    } else if (act === 'export-backup') {
      const payload = { format: 'masar-superapp', version: 2, createdAt: new Date().toISOString(), state: Store.getState() };
      const filename = `masar-superapp-backup-${Store.todayKey()}.json`;
      const content = JSON.stringify(payload, null, 2);
      if (globalThis.AndroidBridge?.saveBackup) {
        globalThis.AndroidBridge.saveBackup(filename, content);
        return;
      }
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      AppUtil.toast('تم تنزيل ملف النسخة الاحتياطية.');
    }
  });

  document.addEventListener('input', e => {
    if (activeLab === 'forms' && e.target.name) {
      ui.formValues[e.target.name] = e.target.value;
    }
  });

  document.addEventListener('change', e => {
    if (e.target.matches('[data-voice-mode]')) {
      VoiceStudio.setMode(e.target.value);
      return;
    }
    if (e.target.dataset.action === 'hw-check') {
      if (e.target.checked) ui.hwChecked[e.target.dataset.key] = true;
      else delete ui.hwChecked[e.target.dataset.key];
      return;
    }
    if (e.target.dataset.action === 'toggle-routine') {
      const item = profile().routine.find(r => r.id === e.target.dataset.id);
      if (item) {
        item.done = e.target.checked;
        Store.addLog({ module: 'routine', activity: item.id, title: `روتين: ${item.label}`, mode: 'transfer', support: 'independent', outcome: item.done ? 'achieved' : 'unrated', context: 'home' });
        render();
      }
    }
  });

  document.addEventListener('submit', async e => {
    const form = e.target;
    if (form.matches('[data-voice-add]')) {
      e.preventDefault();
      return VoiceStudio.addCustomWord(form);
    }
    const act = form.dataset.action;
    if (!act) return;
    e.preventDefault();
    const fd = new FormData(form);

    if (act === 'submit-form-lab') {
      const item = MoazData.formsLab[labIndex % MoazData.formsLab.length];
      for (const f of item.fields) ui.formValues[f.name] = String(fd.get(f.name) || '').trim();
      Store.addLog({ module: 'forms', activity: item.id, title: `كتابة: ${item.title}`, mode: 'practice', support: 'independent', outcome: 'achieved', context: 'home' });
      Store.markCompleted(item.id);
      Store.markDailyStep('moaz-life');
      ui.formResult = 'ممتاز! الخانات كلها واضحة ومرتبة.';
      ui.formOk = true;
      render();
    } else if (act === 'submit-msg-lab') {
      const txt = String(fd.get('msgText') || '').trim();
      ui.formValues.msgText = txt;
      if (txt.length < 12) {
        ui.formResult = 'الرسالة قصيرة جدًا — اتأكد إن فيها المكان والوقت أو اسم المادة.';
        ui.formOk = false;
      } else {
        Store.addLog({ module: 'forms', activity: 'msg-compose', title: 'كتابة رسالة واضحة', mode: 'practice', support: 'independent', outcome: 'achieved', context: 'home' });
        Store.markDailyStep('moaz-life');
        ui.formResult = 'رسالة ممتازة وواضحة ومحددة!';
        ui.formOk = true;
      }
      render();
    } else if (act === 'submit-list-lab') {
      let count = 0;
      for (const [k, v] of fd.entries()) {
        const val = String(v).trim();
        ui.formValues[k] = val;
        if (val) count++;
      }
      if (!count) return AppUtil.toast('اكتب طلبًا واحدًا على الأقل.');
      Store.addLog({ module: 'forms', activity: 'shopping-list', title: `قائمة شراء (${AppUtil.num(count)} عناصر)`, mode: 'practice', support: 'independent', outcome: 'achieved', context: 'home' });
      Store.markDailyStep('moaz-life');
      ui.formResult = `رائع! كتبت ${AppUtil.num(count)} عناصر جاهزة للاستخدام.`;
      ui.formOk = true;
      render();
    } else if (act === 'save-next-activity') {
      profile().nextActivity = String(fd.get('nextAct') || '').trim() || 'راحة قصيرة';
      Store.persist();
      AppUtil.toast('اتثبتت الخطوة الجاية.');
      render();
    } else if (act === 'unlock-pin') {
      if (String(fd.get('pin')) === Store.getState().parentPin) {
        parentUnlocked = true;
        render();
      } else {
        AppUtil.toast('الرمز غير صحيح.');
      }
    } else if (act === 'set-pin') {
      const pin = String(fd.get('pin') || '').trim();
      if (!/^\d{0,4}$/.test(pin) || (pin.length > 0 && pin.length < 4)) {
        return AppUtil.toast('الرمز يجب أن يكون ٤ أرقام أو فارغًا لإلغاء القفل.');
      }
      Store.getState().parentPin = pin;
      parentUnlocked = true;
      Store.persist();
      AppUtil.toast(pin ? 'تم تفعيل رمز ولي الأمر.' : 'تم إلغاء القفل.');
      render();
    } else if (act === 'add-review-card') {
      const sub = String(fd.get('subject') || '').trim();
      const q = String(fd.get('question') || '').trim();
      const a = String(fd.get('answer') || '').trim();
      if (sub && q && a) {
        Store.addReviewCard(sub, q, a);
        AppUtil.toast('اتضافت بطاقة المراجعة.');
        form.reset();
      }
    } else if (act === 'save-goals') {
      profile().goals = String(fd.get('goals') || '').trim();
      Store.persist();
      AppUtil.toast('تم حفظ الأهداف.');
    } else if (act === 'import-backup') {
      const file = form.elements.file.files[0];
      if (!file || file.size > 15000000) return AppUtil.toast('اختاري ملف نسخة صالحة.');
      try {
        const parsed = JSON.parse(await file.text());
        const migrated = Store.migrateLegacyPayload(parsed, Store.getState());
        if (!confirm('استرجاع هذه النسخة سيستبدل بيانات مريم ومعاذ الحالية على هذا الجهاز. هل تريد المتابعة؟')) return;
        Store.persist(migrated, true);
        form.reset();
        AppUtil.toast('تم استرجاع النسخة بنجاح.');
        render();
      } catch (err) {
        AppUtil.toast(err.message || 'تعذّر قراءة ملف النسخة.');
      }
    }
  });

  if (!globalThis.AndroidBridge && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.handleAndroidBack = () => {
    const dlg = document.getElementById('dialog-host');
    if (dlg?.open) { dlg.close(); return true; }
    if (navTab === 'labs' && activeLab) { navigate('labs'); return true; }
    if (navTab === 'parent' && ui.followupId) { ui.followupId = null; render(true); return true; }
    if (navTab !== 'home') { navigate('home'); return true; }
    return false;
  };

  /* ==================== AUTOMATED QC SELF-TEST HARNESS (?selftest=1) ==================== */
  async function runSelfTests() {
    const results = [];
    const assert = (cond, name) => {
      if (!cond) throw new Error(`Failed: ${name}`);
      results.push(name);
    };

    try {
      Store.resetForSelfTest();
      render();

      // 1. Deterministic option shuffling distributes correct answers across positions 0, 1, 2
      const posSet = new Set(MariamData.comprehensionLab.map(item =>
        CommonData.shuffledIndices(`${item.id}-q0`, item.questions[0].options.length).indexOf(0)
      ));
      assert(posSet.size >= 2 && (posSet.has(1) || posSet.has(2)), 'Shuffled options distribute answers beyond index 0');

      // 2. Mariam Comprehension Lab + PPC Gate + Hint1 highlights clueChunk + Retry + Duplicate seed guard
      assert(activeTrack() === 'mariam', 'Default profile is Mariam');
      navigate('labs', 'comprehension', 0, false);
      assert(Boolean(document.querySelector('.diagram-box svg')), 'Mariam diagram renders');
      assert(Boolean(document.querySelector('.ppc-gate')), 'Pause-Plan-Check gate renders');
      document.querySelector('[data-action="ppc"][data-part="pause"]').click();
      document.querySelector('[data-action="ppc"][data-part="plan"]').click();
      document.querySelector('[data-action="hint-up"]').click();
      const q0Clue = MariamData.comprehensionLab[0].questions[0].clueChunk;
      assert(document.querySelectorAll('.chunk-card')[q0Clue].classList.contains('highlight'), 'Hint 1 highlights exact clueChunk');
      document.querySelector('[data-action="pick-choice"][data-val="1"]').click();
      document.querySelector('[data-action="check-mariam-comp"]').click();
      assert(Boolean(document.querySelector('[data-action="retry-self-caught"]')), 'Mariam comprehension wrong pick offers self-caught retry');
      document.querySelector('[data-action="retry-self-caught"]').click();
      document.querySelector('[data-action="pick-choice"][data-val="0"]').click();
      document.querySelector('[data-action="check-mariam-comp"]').click();
      document.querySelector('[data-action="seed-review"]').click();
      assert(profile().reviews.length === 1 && document.querySelector('[data-action="seed-review"]').disabled, 'Review card seeded & duplicate prevented');

      // 3. Mariam Vocab Bridge wrong-answer feedback + retry
      navigate('labs', 'vocab', 0, false);
      document.querySelector('[data-action="vocab-pick"][data-id="vb-1"][data-val="1"]').click();
      assert(Boolean(document.querySelector('[data-action="vocab-retry"][data-id="vb-1"]')), 'Vocab wrong pick offers retry');
      document.querySelector('[data-action="vocab-retry"][data-id="vb-1"]').click();
      document.querySelector('[data-action="vocab-pick"][data-id="vb-1"][data-val="0"]').click();
      assert(profile().vocabMastered.includes('vb-1'), 'Mariam vocab bridge records mastery after retry');

      // 4. Mariam Spelling wrong pick retry + selfCaught increment
      navigate('labs', 'spelling', 0, false);
      const beforeCaught = profile().selfCaughtCount;
      document.querySelector('[data-action="pick-choice"][data-val="1"]').click();
      document.querySelector('[data-action="check-spelling"]').click();
      assert(Boolean(document.querySelector('[data-action="spell-retry"]')), 'Spelling wrong pick offers retry');
      document.querySelector('[data-action="spell-retry"]').click();
      document.querySelector('[data-action="pick-choice"][data-val="0"]').click();
      document.querySelector('[data-action="check-spelling"]').click();
      assert(profile().selfCaughtCount === beforeCaught + 1 && profile().logs.some(l => l.module === 'spelling'), 'Spelling retry tracks self-caught correction');

      // 5. Mariam Math wrong Step 0 retry recovery + grouped scratchpad
      navigate('labs', 'math', 1, false);
      assert(Boolean(document.querySelector('.math-group-pad .math-group-box')), 'Math division problem renders grouped visual pad');
      document.querySelector('[data-action="math-pick"][data-step="0"][data-val="1"]').click();
      document.querySelector('[data-action="math-check"][data-step="0"]').click();
      assert(Boolean(document.querySelector('[data-action="math-retry"][data-step="0"]')), 'Math wrong step 0 offers retry instead of lockout');
      document.querySelector('[data-action="math-retry"][data-step="0"]').click();
      for (let s = 0; s < 3; s++) {
        document.querySelector(`[data-action="math-pick"][data-step="${s}"][data-val="0"]`).click();
        document.querySelector(`[data-action="math-check"][data-step="${s}"]`).click();
      }
      assert(profile().logs.some(l => l.module === 'math' && l.outcome === 'achieved'), 'Mariam 3-step math completes cleanly after retry');

      // 6. Mariam Homework checkbox persistence across re-renders
      navigate('labs', 'homework', 0, false);
      const hwBox = document.querySelector('[data-action="hw-check"][data-key="hw-1-0"]');
      hwBox.click();
      document.querySelector('[data-action="add-self-caught"]').click();
      assert(document.querySelector('[data-action="hw-check"][data-key="hw-1-0"]').checked === true, 'Homework checkbox persists across re-render');

      // 7. Baseline mode for Mariam hides hints
      navigate('labs', 'comprehension', 0, true);
      assert(!document.querySelector('[data-action="hint-up"]'), 'Mariam baseline hides hints');

      // 8. Parent PIN auto-lock + Today dual-child snapshot + Follow-up defer
      Store.getState().parentPin = '1234';
      parentUnlocked = true;
      parentTab = 'today';
      navigate('parent');
      assert(document.body.innerText.includes('نظرة سريعة على الطفلين'), 'Parent 5-min snapshot shows both kids');
      navigate('home');
      navigate('parent');
      assert(Boolean(document.querySelector('[data-action="unlock-pin"]')), 'Parent PIN auto-relocks when leaving parent tab');
      Store.getState().parentPin = '';

      Store.scheduleFollowup('mariam-comp');
      profile().followups[0].due = new Date(Date.now() - 1000).toISOString();
      navigate('home');
      document.querySelector('[data-action="open-followup"]').click();
      const beforeDeferLogs = profile().logs.length;
      document.querySelector('[data-action="followup-defer"]').click();
      assert(profile().logs.length === beforeDeferLogs, 'Deferring follow-up logs zero negative records');
      profile().followups[0].due = new Date(Date.now() - 1000).toISOString();
      navigate('home');
      document.querySelector('[data-action="open-followup"]').click();
      document.querySelector('[data-action="followup-rate"][data-val="independent"]').click();
      assert(profile().logs.some(l => l.mode === 'transfer'), 'Mariam transfer follow-up logs transfer mode');

      // 9. Switch to Moaz & verify review card visibility on Home
      document.querySelector('[data-action="switch-profile"][data-id="moaz"]').click();
      assert(activeTrack() === 'moaz', 'Switched to Moaz');
      Store.addReviewCard('تواصل', 'سؤال مراجعة لمعاذ؟', 'إجابة');
      navigate('home');
      assert(document.body.innerText.includes('بطاقة مراجعة جاهزة'), 'Moaz due review cards appear on Home');

      // 10. Moaz Listening vc-1 (2 questions) does NOT prematurely complete on Q1 + retry works
      navigate('labs', 'listening', 0, false);
      document.querySelector('[data-action="pick-choice"][data-val="1"]').click();
      document.querySelector('[data-action="check-moaz-comp"]').click();
      assert(Boolean(document.querySelector('[data-action="moaz-comp-retry"]')), 'Moaz listening wrong pick offers retry');
      document.querySelector('[data-action="moaz-comp-retry"]').click();
      document.querySelector('[data-action="pick-choice"][data-val="0"]').click();
      document.querySelector('[data-action="check-moaz-comp"]').click();
      assert(!profile().completedIds.includes('vc-1'), 'Moaz listening vc-1 does NOT complete on Q1 alone');
      document.querySelector('[data-action="next-comp-q"]').click();
      document.querySelector('[data-action="pick-choice"][data-val="0"]').click();
      document.querySelector('[data-action="check-moaz-comp"]').click();
      assert(profile().completedIds.includes('vc-1'), 'Moaz listening vc-1 completes after Q2');

      // 11. Moaz Connectors & Narrative single-click retell guard
      navigate('labs', 'connectors', 0, false);
      document.querySelector('[data-action="conn-pick"][data-good="true"]').click();
      assert(profile().logs.some(l => l.module === 'connectors' && l.outcome === 'achieved'), 'Moaz connector builder works');

      navigate('labs', 'narrative', 0, false);
      document.querySelector('[data-action="pick-choice"][data-val="0"]').click();
      document.querySelector('[data-action="check-moaz-nar"]').click();
      assert(document.querySelectorAll('.story-box').length === 5, 'Moaz 5-box storyboard renders');
      document.querySelector('[data-action="nar-retell"]').click();
      assert(document.querySelector('[data-action="nar-retell"]').disabled, 'Narrative retell button prevents duplicate logs');

      // 12. Moaz Home -> Pragmatics smart routing jumps to Community tab when pragmatics done
      MoazData.pragmaticsCommunityLab.filter(x => x.tab === 'pragmatics').forEach(x => Store.markCompleted(x.id));
      navigate('home');
      const lifeBtn = document.querySelectorAll('.route-step button')[2];
      lifeBtn.click();
      assert(ui.pragTab === 'community', 'Moaz Home routes to community tab once pragmatics are completed');
      document.querySelector('[data-action="pick-choice"][data-val="0"]').click();
      document.querySelector('[data-action="check-moaz-prag"]').click();
      assert(profile().logs.some(l => l.module === 'community'), 'Moaz community safety scenario logs');

      // 13. Moaz Forms: short WhatsApp shows warn box + shopping list preserves values
      navigate('labs', 'forms', 2, false);
      const msgArea = document.querySelector('textarea[name="msgText"]');
      msgArea.value = 'ألو';
      document.querySelector('[data-action="submit-msg-lab"]').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      assert(Boolean(document.querySelector('.feedback-box.warn')), 'Short WhatsApp message renders amber warn feedback');

      navigate('labs', 'forms', 4, false);
      const item0 = document.querySelector('input[name="item0"]');
      item0.value = 'لبن';
      item0.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-action="submit-list-lab"]').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      assert(document.querySelector('input[name="item0"]').value === 'لبن', 'Shopping list preserves entered items across submit');

      // 14. Moaz Speech: baseline hides model, pacing does not wipe form input, custom add/del, self-done, virtual mic ephemeral
      navigate('labs', 'speech', 0, false);
      const customWordInput = document.querySelector('[data-voice-add] input[name="word"]');
      customWordInput.value = 'تجربة';
      document.querySelector('[data-voice="pace"]').click();
      await new Promise(r => setTimeout(r, 1100));
      assert(document.querySelector('[data-voice-add] input[name="word"]').value === 'تجربة', 'Speech pacing tick does not wipe custom-word form input');
      document.querySelector('[data-voice="pace"]').click();

      document.querySelector('[data-voice="self-done"]').click();
      assert(Store.isDailyDone('moaz-speech'), 'Moaz independent self-done marks daily speech step complete');

      // Add and delete custom word (stub confirm)
      const origConfirm = window.confirm;
      window.confirm = () => true;
      const formAdd = document.querySelector('[data-voice-add]');
      formAdd.elements.word.value = 'مفتاح';
      formAdd.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      assert(profile().voice.words.length === 1, 'Custom word added');
      document.querySelector('[data-voice="del-word"]').click();
      assert(profile().voice.words.length === 0, 'Custom word deleted cleanly');
      window.confirm = origConfirm;

      // Baseline mode hides audio model button
      document.querySelector('[data-voice="group"][data-val="words"]').click();
      const modeSel = document.querySelector('[data-voice-mode]');
      modeSel.value = 'baseline';
      modeSel.dispatchEvent(new Event('change', { bubbles: true }));
      assert(!document.querySelector('[data-voice="play-model"]'), 'Voice baseline mode hides audio model button');

      if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
        const recBtn = document.querySelector('[data-voice="record"][data-kind="child"]');
        recBtn.click();
        await new Promise(r => setTimeout(r, 450));
        const stopBtn = document.querySelector('[data-voice="record"][data-kind="child"]');
        if (stopBtn && stopBtn.textContent.includes('وقّف')) stopBtn.click();
        await new Promise(r => setTimeout(r, 250));
        assert(!JSON.stringify(Store.getState()).includes('blob:'), 'Child recording never persisted to state');
      }

      // 15. Legacy Nov 6 backup import compatibility test
      const legacySample = {
        format: 'masar-studio',
        version: 1,
        learning: {
          version: 1, active: 'study', large: false,
          data: {
            study: { goals: 'هدف مريم القديم', logs: [{ id: 'old1', date: new Date().toISOString(), module: 'reading', activity: 'r1', title: 'قراءة قديمة', mode: 'baseline', context: 'home', outcome: 'independent', performance: 'achieved', note: '' }], reviews: [] },
            talk: { goals: 'هدف معاذ القديم', logs: [{ id: 'old2', date: new Date().toISOString(), module: 'expression', activity: 'speech-word', title: 'نطق قديم', mode: 'practice', context: 'home', outcome: 'prompt', performance: 'partial', note: '' }], reviews: [] }
          }
        },
        voice: { words: [], models: {}, notes: {} }
      };
      const migrated = Store.migrateLegacyPayload(legacySample, Store.getState());
      assert(migrated.data.mariam.goals === 'هدف مريم القديم' && migrated.data.moaz.logs[0].module === 'speech', 'Legacy Nov 6 migration preserves and maps logs');

      // 16. Printable report view renders cleanly without ES2023 findLast
      navigate('parent');
      parentTab = 'report';
      render();
      assert(document.querySelector('table tbody tr') !== null, 'Parent printable report renders table cleanly');

      // 17. Android native back button hook navigates cleanly from active lab -> labs -> home -> false
      navigate('labs', 'routine', 0, false);
      assert(typeof window.handleAndroidBack === 'function' && window.handleAndroidBack() === true && activeLab === null && navTab === 'labs', 'Android back exits active lab to labs index');
      assert(window.handleAndroidBack() === true && navTab === 'home', 'Android back returns from labs to home');
      assert(window.handleAndroidBack() === false, 'Android back returns false at root home');

      // 18. Web PWA install UX (protocol-aware for localhost/HTTPS PWA vs file:// single HTML)
      installDismissed = false;
      try { sessionStorage.removeItem('masar.installDismissed'); } catch {}
      navigate('home');
      if (isWebHosted()) {
        assert(!document.getElementById('install-btn').hidden && Boolean(document.querySelector('.install-banner')), 'Web mode shows topbar install button and Home install banner');
        let promptCalled = false;
        const fakePrompt = new Event('beforeinstallprompt', { cancelable: true });
        fakePrompt.prompt = () => { promptCalled = true; return Promise.resolve(); };
        fakePrompt.userChoice = Promise.resolve({ outcome: 'accepted' });
        window.dispatchEvent(fakePrompt);
        assert(document.querySelector('.install-banner [data-action="install-app"]')?.textContent.includes('ثبّت التطبيق الآن'), 'beforeinstallprompt activates 1-tap install CTA');
        document.querySelector('.install-banner [data-action="install-app"]').click();
        await new Promise(r => setTimeout(r, 30));
        assert(promptCalled && deferredInstallPrompt === null, 'Clicking install CTA invokes native prompt and clears deferred state');
        document.getElementById('install-btn').click();
        assert(document.getElementById('dialog-host').open === true, 'Topbar install button opens install guide modal when native prompt unavailable');
        document.getElementById('dialog-host').close();
        installDismissed = false;
        render();
        document.querySelector('[data-action="dismiss-install"]').click();
        assert(!document.querySelector('.install-banner'), 'Dismiss hides Home install banner cleanly');
        installDismissed = false;
        try { sessionStorage.removeItem('masar.installDismissed'); } catch {}
      } else {
        assert(document.getElementById('install-btn').hidden === true && !document.querySelector('.install-banner'), 'file:// single-HTML mode hides web install banner');
      }

      navigate('home');
      const badge = document.createElement('div');
      badge.id = 'selftest-result';
      badge.textContent = `PASS: ${results.length}/${results.length}`;
      badge.style.cssText = 'position:fixed;top:0;left:0;background:#1b7a52;color:#fff;padding:8px 14px;z-index:9999;font-weight:700';
      document.body.appendChild(badge);
    } catch (err) {
      const badge = document.createElement('div');
      badge.id = 'selftest-result';
      badge.textContent = `FAIL: ${err.message}`;
      badge.style.cssText = 'position:fixed;top:0;left:0;background:#a8323c;color:#fff;padding:8px 14px;z-index:9999;font-weight:700';
      document.body.appendChild(badge);
    }
  }

  render();
  if (Store.isSelfTest) {
    setTimeout(runSelfTests, 120);
  } else {
    const viewParam = new URLSearchParams(location.search).get('view');
    if (viewParam === 'mariam-comp') { Store.getState().active = 'mariam'; navigate('labs', 'comprehension', 0, false); }
    else if (viewParam === 'mariam-math') { Store.getState().active = 'mariam'; navigate('labs', 'math', 1, false); }
    else if (viewParam === 'moaz-home') { Store.getState().active = 'moaz'; navigate('home'); }
    else if (viewParam === 'moaz-connectors') { Store.getState().active = 'moaz'; navigate('labs', 'connectors', 0, false); }
    else if (viewParam === 'moaz-speech') { Store.getState().active = 'moaz'; navigate('labs', 'speech', 0, false); }
    else if (viewParam === 'moaz-pragmatics') { Store.getState().active = 'moaz'; navigate('labs', 'pragmatics', 0, false); }
    else if (viewParam === 'parent-today') { parentTab = 'today'; navigate('parent'); }
    else if (viewParam === 'parent-report') { parentTab = 'report'; navigate('parent'); }
  }
})();

'use strict';

const Store = (() => {
  const isSelfTest = new URLSearchParams(location.search).get('selftest') === '1';
  const storageKey = isSelfTest ? 'masar.superapp.selftest.v2' : 'masar.superapp.v2';

  const validModules = new Set([
    'comprehension', 'vocab', 'spelling', 'math', 'homework',
    'listening', 'connectors', 'narrative', 'pragmatics', 'community', 'forms', 'speech', 'routine'
  ]);

  let lastStored = null;
  let storageLocked = false;
  let storageWarning = '';

  function uid() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
  }

  function todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function defaultProfile(id) {
    const base = {
      name: id === 'mariam' ? 'مريم' : 'معاذ',
      goals: '',
      logs: [],
      reviews: [],
      followups: [],
      completedIds: [],
      vocabMastered: [],
      selfCaughtCount: 0,
      dailyDone: { date: todayKey(), steps: [] },
      routine: id === 'moaz' ? MoazData.dailyRoutinePresets.map(r => ({ ...r })) : [],
      nextActivity: id === 'moaz' ? 'وقت الراحة أو هواية من اختياري' : 'استراحة قصيرة ٥ دقائق',
      voice: { words: [], models: {}, notes: {} }
    };
    return base;
  }

  function emptyState() {
    return {
      version: 2,
      active: 'mariam',
      large: false,
      parentPin: '',
      data: {
        mariam: defaultProfile('mariam'),
        moaz: defaultProfile('moaz')
      }
    };
  }

  function validateVoice(value) {
    if (!value) return { words: [], models: {}, notes: {} };
    if (!Array.isArray(value.words) || value.words.length > 40 || !value.models || !value.notes) {
      throw new Error('بيانات النطق غير صالحة.');
    }
    const baseIds = new Set([...speechWords.map(w => w.id), ...MoazData.pacedPhrases.map(p => p.id)]);
    const words = value.words.map(item => {
      if (!item || typeof item.id !== 'string' || !/^word-[a-zA-Z0-9-]+$/.test(item.id) || baseIds.has(item.id) ||
          typeof item.word !== 'string' || !item.word.trim() || item.word.length > 50 ||
          typeof item.phrase !== 'string' || item.phrase.length > 100) {
        throw new Error('كلمة مخصصة غير صالحة في النسخة.');
      }
      baseIds.add(item.id);
      const target = typeof item.target === 'string' ? item.target.slice(0, 50) : '';
      return { id: item.id, word: item.word.trim(), phrase: item.phrase.trim(), ...(target ? { target } : {}) };
    });
    const validKeys = new Set([...baseIds].flatMap(id => [`${id}:word`, `${id}:phrase`]));
    const models = {};
    for (const [k, src] of Object.entries(value.models)) {
      if (!validKeys.has(k) || typeof src !== 'string' || src.length > 360000 ||
          !/^data:audio\/[\w.+-]+(?:;[\w=.-]+)*;base64,[A-Za-z0-9+/=]+$/.test(src)) {
        throw new Error('نموذج صوتي غير صالح.');
      }
      models[k] = src;
    }
    const notes = {};
    for (const [k, rating] of Object.entries(value.notes)) {
      if (!validKeys.has(k) || !['alone', 'help', 'again'].includes(rating)) {
        throw new Error('ملاحظة صوتية غير صالحة.');
      }
      notes[k] = rating;
    }
    return { words, models, notes };
  }

  function validateLogs(rawLogs) {
    if (!Array.isArray(rawLogs) || rawLogs.length > 5000) throw new Error('سجل المحاولات غير صالح.');
    const seen = new Set();
    return rawLogs.map(raw => {
      if (!raw || typeof raw.id !== 'string' || !validDate(raw.date) || seen.has(raw.id)) {
        throw new Error('سجل محاولة مكرر أو غير صالح.');
      }
      seen.add(raw.id);
      const mod = validModules.has(raw.module) ? raw.module : 'comprehension';
      const mode = CommonData.hasKey(CommonData.modeNames, raw.mode) ? raw.mode : 'practice';
      const support = CommonData.hasKey(CommonData.supportNames, raw.support) ? raw.support
        : CommonData.hasKey(CommonData.supportNames, raw.outcome) ? raw.outcome
        : raw.outcome === 'prompt' ? 'hint'
        : raw.outcome === 'supported' ? 'model' : 'unrated';
      const outcome = CommonData.hasKey(CommonData.outcomeNames, raw.outcome) ? raw.outcome
        : CommonData.hasKey(CommonData.outcomeNames, raw.performance) ? raw.performance
        : raw.performance === 'achieved' ? 'achieved' : 'unrated';
      const context = CommonData.hasKey(CommonData.contextNames, raw.context) ? raw.context : 'home';
      return {
        id: raw.id.slice(0, 100),
        date: raw.date,
        module: mod,
        activity: String(raw.activity || '').slice(0, 100),
        title: String(raw.title || '').slice(0, 160),
        mode,
        support,
        outcome,
        context,
        note: String(raw.note || '').slice(0, 360)
      };
    });
  }

  function validateReviews(rawReviews) {
    if (!Array.isArray(rawReviews) || rawReviews.length > 500) throw new Error('بطاقات المراجعة غير صالحة.');
    const seen = new Set();
    return rawReviews.map(c => {
      if (!c || typeof c.id !== 'string' || seen.has(c.id) ||
          typeof c.subject !== 'string' || !c.subject.trim() ||
          typeof c.question !== 'string' || !c.question.trim() ||
          typeof c.answer !== 'string' || !c.answer.trim() || !validDate(c.due)) {
        throw new Error('بطاقة مراجعة غير صالحة.');
      }
      seen.add(c.id);
      return {
        id: c.id.slice(0, 80),
        subject: c.subject.trim().slice(0, 50),
        question: c.question.trim().slice(0, 300),
        answer: c.answer.trim().slice(0, 400),
        due: c.due
      };
    });
  }

  function validateFollowups(raw, track) {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > 20) throw new Error('قائمة المتابعة غير صالحة.');
    const checks = track === 'mariam' ? MariamData.realWorldChecks : MoazData.realWorldChecks;
    const seen = new Set();
    return raw.filter(item => item && typeof item.id === 'string' && !seen.has(item.id) &&
      CommonData.hasKey(checks, item.checkId) && validDate(item.due) && seen.add(item.id))
      .map(item => ({ id: item.id.slice(0, 80), checkId: item.checkId, due: item.due }));
  }

  function validateProfile(raw, id) {
    const def = defaultProfile(id);
    if (!raw || typeof raw !== 'object') return def;
    const routine = id === 'moaz' && Array.isArray(raw.routine) && raw.routine.length
      ? raw.routine.slice(0, 20).map((r, i) => ({
          id: String(r.id || `rt-${i}`),
          group: String(r.group || 'يومي').slice(0, 50),
          label: String(r.label || '').slice(0, 120),
          done: Boolean(r.done)
        })).filter(r => r.label)
      : def.routine;
    return {
      name: def.name,
      goals: typeof raw.goals === 'string' ? raw.goals.slice(0, 1500) : '',
      logs: validateLogs(raw.logs || []),
      reviews: validateReviews(raw.reviews || []),
      followups: validateFollowups(raw.followups, id),
      completedIds: Array.isArray(raw.completedIds) ? [...new Set(raw.completedIds.map(String))].slice(0, 500) : [],
      vocabMastered: Array.isArray(raw.vocabMastered) ? [...new Set(raw.vocabMastered.map(String))].slice(0, 200) : [],
      selfCaughtCount: Number.isFinite(raw.selfCaughtCount) && raw.selfCaughtCount >= 0 ? Math.floor(raw.selfCaughtCount) : 0,
      dailyDone: raw.dailyDone && typeof raw.dailyDone.date === 'string' && Array.isArray(raw.dailyDone.steps)
        ? { date: raw.dailyDone.date, steps: raw.dailyDone.steps.map(String).slice(0, 10) }
        : def.dailyDone,
      routine,
      nextActivity: typeof raw.nextActivity === 'string' ? raw.nextActivity.slice(0, 120) : def.nextActivity,
      voice: id === 'moaz' ? validateVoice(raw.voice) : { words: [], models: {}, notes: {} }
    };
  }

  function validateState(source) {
    if (!source || source.version !== 2 || !['mariam', 'moaz'].includes(source.active) || typeof source.large !== 'boolean') {
      throw new Error('نسخة البيانات غير مدعومة.');
    }
    return {
      version: 2,
      active: source.active,
      large: source.large,
      parentPin: typeof source.parentPin === 'string' && /^\d{0,4}$/.test(source.parentPin) ? source.parentPin : '',
      data: {
        mariam: validateProfile(source.data?.mariam, 'mariam'),
        moaz: validateProfile(source.data?.moaz, 'moaz')
      }
    };
  }

  // Backward-compatible migration from Masar-Studio (2026-11-06) & Moaz-Communication (2026-11-06)
  function migrateLegacyPayload(raw, currentState) {
    if (raw?.format === 'masar-superapp' && raw?.version === 2) {
      return validateState(raw.state);
    }
    if ((raw?.format === 'masar-studio' || raw?.format === 'moaz-communication') && raw?.version === 1) {
      const next = JSON.parse(JSON.stringify(currentState));
      const legacy = raw.learning?.data || {};
      const mapLegacyModule = m => ({
        reading: 'comprehension', study: 'comprehension', spelling: 'spelling', math: 'math', focus: 'homework',
        listening: 'listening', expression: 'connectors', narrative: 'narrative', social: 'pragmatics',
        routine: 'routine', speech: 'speech'
      })[m] || 'comprehension';

      const mapLogs = (arr, isMoaz) => (arr || []).filter(l => l && l.outcome !== 'skip').map(l => {
        const isOldVoice = isMoaz && l.module === 'expression' && l.activity === 'speech-word';
        return {
          id: String(l.id || uid()),
          date: validDate(l.date) ? l.date : new Date().toISOString(),
          module: isOldVoice ? 'speech' : mapLegacyModule(l.module),
          activity: String(l.activity || ''),
          title: String(l.title || 'نشاط سابق'),
          mode: CommonData.hasKey(CommonData.modeNames, l.mode) ? l.mode : 'practice',
          support: l.outcome === 'independent' ? 'independent' : l.outcome === 'prompt' ? 'hint' : l.outcome === 'supported' ? 'model' : 'unrated',
          outcome: l.performance === 'achieved' ? 'achieved' : l.performance === 'partial' ? 'partial' : l.performance === 'retry' ? 'retry' : 'unrated',
          context: l.context === 'specialist' ? 'specialist' : l.context === 'school' ? 'school' : 'home',
          note: String(l.note || '').slice(0, 360)
        };
      });

      if (legacy.study && raw.format === 'masar-studio') {
        next.data.mariam.goals = String(legacy.study.goals || '').slice(0, 1500);
        next.data.mariam.logs = validateLogs(mapLogs(legacy.study.logs, false));
        next.data.mariam.reviews = validateReviews(legacy.study.reviews || []);
      }
      if (legacy.talk) {
        next.data.moaz.goals = String(legacy.talk.goals || '').slice(0, 1500);
        next.data.moaz.logs = validateLogs(mapLogs(legacy.talk.logs, true));
        if (raw.voice) next.data.moaz.voice = validateVoice(raw.voice);
      }
      return validateState(next);
    }
    throw new Error('الملف ليس نسخة صالحة من مسار سوبر آب أو مسار المتكامل.');
  }

  function load() {
    if (isSelfTest) {
      localStorage.removeItem(storageKey);
      lastStored = null;
      return emptyState();
    }
    let raw = null;
    try {
      raw = localStorage.getItem(storageKey);
      lastStored = raw;
    } catch {
      storageWarning = 'التخزين المحلي مقفول في هذا المتصفح. يمكنك استخدام البرنامج وتصدير نسخة قبل الإغلاق.';
      return emptyState();
    }
    if (!raw) return emptyState();
    try {
      return validateState(JSON.parse(raw));
    } catch {
      storageLocked = true;
      storageWarning = 'تعذّر قراءة السجل المحفوظ سابقًا. تم حماية السجل القديم؛ يمكنك استيراد نسخة احتياطية سليمة.';
      return emptyState();
    }
  }

  let state = load();

  function persist(next = state, forceReplace = false) {
    state = next;
    if (storageLocked && !forceReplace) return false;
    try {
      if (!forceReplace && !isSelfTest && localStorage.getItem(storageKey) !== lastStored) {
        storageLocked = true;
        storageWarning = 'السجل اتغيّر في تبويب تاني. صدّري نسخة احتياطية قبل تحديث الصفحة.';
        return false;
      }
      const raw = JSON.stringify(next);
      localStorage.setItem(storageKey, raw);
      lastStored = raw;
      storageLocked = false;
      storageWarning = '';
      return true;
    } catch {
      storageWarning = 'المتصفح لم يتمكن من الحفظ الآن. صدّري نسخة من أدوات ولي الأمر.';
      return false;
    }
  }

  function getState() { return state; }
  function current() { return state.data[state.active]; }
  function getWarning() { return storageWarning; }

  function addLog(entry) {
    const profile = current();
    if (profile.logs.length >= 5000) return false;
    profile.logs.push({
      id: entry.id || uid(),
      date: new Date().toISOString(),
      module: validModules.has(entry.module) ? entry.module : 'comprehension',
      activity: String(entry.activity || '').slice(0, 100),
      title: String(entry.title || '').slice(0, 160),
      mode: CommonData.hasKey(CommonData.modeNames, entry.mode) ? entry.mode : 'practice',
      support: CommonData.hasKey(CommonData.supportNames, entry.support) ? entry.support : 'unrated',
      outcome: CommonData.hasKey(CommonData.outcomeNames, entry.outcome) ? entry.outcome : 'unrated',
      context: CommonData.hasKey(CommonData.contextNames, entry.context) ? entry.context : 'home',
      note: String(entry.note || '').slice(0, 360)
    });
    return persist();
  }

  function markCompleted(itemId) {
    const profile = current();
    if (!profile.completedIds.includes(itemId)) {
      profile.completedIds.push(itemId);
    }
    return persist();
  }

  function markDailyStep(stepId) {
    const profile = current();
    const today = todayKey();
    if (profile.dailyDone.date !== today) {
      profile.dailyDone = { date: today, steps: [] };
    }
    if (!profile.dailyDone.steps.includes(stepId)) {
      profile.dailyDone.steps.push(stepId);
    }
    return persist();
  }

  function isDailyDone(stepId) {
    const d = current().dailyDone;
    return d.date === todayKey() && d.steps.includes(stepId);
  }

  function addReviewCard(subject, question, answer) {
    const profile = current();
    if (profile.reviews.length >= 500) return false;
    const exists = profile.reviews.some(c => c.question === question.trim());
    if (exists) return true;
    profile.reviews.push({
      id: uid(),
      subject: subject.trim().slice(0, 50),
      question: question.trim().slice(0, 300),
      answer: answer.trim().slice(0, 400),
      due: new Date().toISOString()
    });
    return persist();
  }

  function scheduleFollowup(checkId) {
    const profile = current();
    if (profile.followups.some(f => f.checkId === checkId)) return false;
    const due = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    profile.followups.push({ id: uid(), checkId, due });
    return persist();
  }

  function resetForSelfTest() {
    if (!isSelfTest) return;
    state = emptyState();
    persist(state, true);
  }

  return {
    isSelfTest,
    uid,
    todayKey,
    getState,
    current,
    getWarning,
    persist,
    validateState,
    migrateLegacyPayload,
    addLog,
    markCompleted,
    markDailyStep,
    isDailyDone,
    addReviewCard,
    scheduleFollowup,
    resetForSelfTest
  };
})();

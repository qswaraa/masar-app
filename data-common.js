'use strict';

const CommonData = (() => {
  const modeNames = {
    baseline: 'خط البداية (قبل المساعدة)',
    practice: 'تدريب موجّه',
    transfer: 'تطبيق في الحياة اليومية'
  };

  const supportNames = {
    independent: 'باستقلال',
    hint: 'بتلميح بسيط',
    model: 'بنموذج أو شرح',
    unrated: 'غير محدد'
  };

  function supportLabel(key, track) {
    if (key === 'independent') return track === 'mariam' ? 'بنفسها' : track === 'moaz' ? 'بنفسه' : 'باستقلال';
    return supportNames[key] || supportNames.unrated;
  }

  const outcomeNames = {
    achieved: 'تحقّق الهدف',
    partial: 'تحقّق جزئي',
    retry: 'يحتاج إعادة',
    unrated: 'ملاحظة فقط'
  };

  const contextNames = {
    home: 'البيت',
    school: 'المدرسة',
    community: 'خارج البيت',
    specialist: 'مع المختص'
  };

  function hasKey(obj, key) {
    return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function findLastItem(arr, predicate) {
    if (!Array.isArray(arr)) return undefined;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (predicate(arr[i], i, arr)) return arr[i];
    }
    return undefined;
  }

  // Deterministic, balanced permutation so correct answers never sit predictably at index 0
  function shuffledIndices(seed, len) {
    const out = [];
    for (let i = 0; i < len; i++) out.push(i);
    if (len < 2) return out;
    let h = 2166136261;
    const s = String(seed || '0');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    for (let i = len - 1; i > 0; i--) {
      h ^= h >>> 13;
      h = Math.imul(h, 1274126177);
      const j = (h >>> 0) % (i + 1);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  const evidenceSources = [
    {
      title: 'IES / WWC — تدخلات القراءة والفهم للصفوف ٤–٩',
      note: 'تقسيم النص، توضيح المفردات الصعبة، وطرح أسئلة السبب والفكرة الرئيسية.',
      url: 'https://ies.ed.gov/ncee/wwc/PracticeGuide/29'
    },
    {
      title: 'IES / WWC — تنظيم المذاكرة والمراجعة المتباعدة',
      note: 'الربط البصري واللفظي مع استرجاع متباعد بدل الحفظ المزدحم.',
      url: 'https://ies.ed.gov/ncee/wwc/PracticeGuide/1'
    },
    {
      title: 'Taha & Saiegh-Haddad — التدخل الإملائي والصرفي بالعربية',
      note: 'التدريب على نمط إملائي واحد في المرة مع الجذر والبنية الصوتية.',
      url: 'https://pubmed.ncbi.nlm.nih.gov/25821152/'
    },
    {
      title: 'ASHA — اضطرابات اللغة المنطوقة والمكتوبة',
      note: 'تمييز الفهم عن التعبير وتدريب السرد والروابط في مواقف حقيقية.',
      url: 'https://www.asha.org/practice-portal/clinical-topics/spoken-language-disorders/'
    },
    {
      title: 'ASHA — أصوات الكلام وتنظيم سرعة النطق',
      note: 'التركيز على وضوح الرسالة للمستمع والتدرج من التدريب إلى الكلام الطبيعي.',
      url: 'https://www.asha.org/practice-portal/clinical-topics/articulation-and-phonology/'
    },
    {
      title: 'ASHA — التواصل الاجتماعي والبراجماتيكا',
      note: 'بدء الحوار وتبادل الأدوار وإصلاح سوء الفهم وقراءة السياق الاجتماعي.',
      url: 'https://www.asha.org/practice-portal/clinical-topics/social-communication-disorder/'
    },
    {
      title: 'CPS — تقييم ودعم صعوبات التعلم',
      note: 'اختبار الذكاء وحده لا ينفي صعوبة القراءة أو الكتابة؛ يلزم فحص تحصيلي مباشر.',
      url: 'https://cps.ca/en/documents/position/learning-disorder'
    },
    {
      title: 'AAIDD — السلوك التكييفي والدعم الفردي في الحياة اليومية',
      note: 'بناء الاستقلال المجتمعي والعملي بالربط مع نقاط القوة المنزلية.',
      url: 'https://aaidd.org/intellectual-disability/definition/'
    }
  ];

  const diagrams = {
    evaporation: `<svg viewBox="0 0 420 170" role="img" aria-label="رسم توضيحي للتبخر: ماء يسخن ويتحول إلى بخار">
      <defs><marker id="arr-evap" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#1b5e7a"/></marker></defs>
      <rect x="8" y="8" width="404" height="154" rx="14" fill="#f0f7fc" stroke="#c8dceb"/>
      <circle cx="62" cy="48" r="24" fill="#f7c948"/>
      <rect x="34" y="108" width="120" height="34" rx="10" fill="#4aa3d8"/>
      <text x="94" y="130" text-anchor="middle" font-size="14" fill="#fff" font-weight="700">ماء سائل</text>
      <path d="M168 122 L222 122" stroke="#1b5e7a" stroke-width="3" marker-end="url(#arr-evap)"/>
      <path d="M262 122 Q254 98 266 78 T268 42" fill="none" stroke="#6aaed6" stroke-width="3" stroke-dasharray="4 4"/>
      <path d="M294 122 Q286 98 298 78 T300 42" fill="none" stroke="#6aaed6" stroke-width="3" stroke-dasharray="4 4"/>
      <path d="M326 122 Q318 98 330 78 T332 42" fill="none" stroke="#6aaed6" stroke-width="3" stroke-dasharray="4 4"/>
      <text x="296" y="142" text-anchor="middle" font-size="14" fill="#124459" font-weight="700">بخار يصعد للهواء</text>
      <text x="195" y="108" text-anchor="middle" font-size="13" fill="#a35c14" font-weight="700">+ حرارة</text>
    </svg>`,

    condensation: `<svg viewBox="0 0 420 170" role="img" aria-label="رسم توضيحي للتكاثف: بخار يبرد ويتحول لقطرات على كوب بارد">
      <defs><marker id="arr-cond" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#1b5e7a"/></marker></defs>
      <rect x="8" y="8" width="404" height="154" rx="14" fill="#f0f7fc" stroke="#c8dceb"/>
      <text x="86" y="60" text-anchor="middle" font-size="14" fill="#124459" font-weight="700">بخار دافئ في الهواء</text>
      <path d="M40 82 Q70 72 95 84 T145 82" fill="none" stroke="#7ab3d6" stroke-width="3" stroke-dasharray="4 4"/>
      <path d="M155 82 L205 82" stroke="#1b5e7a" stroke-width="3" marker-end="url(#arr-cond)"/>
      <text x="180" y="70" text-anchor="middle" font-size="12" fill="#1b5e7a" font-weight="700">يبرد</text>
      <polygon points="245,42 325,42 313,138 257,138" fill="#d9eefb" stroke="#1b5e7a" stroke-width="2.5"/>
      <text x="285" y="96" text-anchor="middle" font-size="13" fill="#124459" font-weight="700">كوب بارد</text>
      <circle cx="239" cy="76" r="5" fill="#2b8cbe"/><circle cx="241" cy="104" r="5" fill="#2b8cbe"/>
      <circle cx="330" cy="84" r="5" fill="#2b8cbe"/><circle cx="326" cy="114" r="5" fill="#2b8cbe"/>
      <text x="285" y="154" text-anchor="middle" font-size="13" fill="#1b7a52" font-weight="700">قطرات ماء من الخارج</text>
    </svg>`,

    photosynthesis: `<svg viewBox="0 0 420 170" role="img" aria-label="رسم توضيحي للبناء الضوئي في النبات">
      <defs>
        <marker id="arr-sun" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="#d99a1e"/></marker>
        <marker id="arr-leaf" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#1b7a52"/></marker>
      </defs>
      <rect x="8" y="8" width="404" height="154" rx="14" fill="#f3faf5" stroke="#c3e2cc"/>
      <circle cx="56" cy="44" r="20" fill="#f7c948"/>
      <text x="56" y="78" text-anchor="middle" font-size="12" fill="#7c4209" font-weight="700">ضوء الشمس</text>
      <rect x="200" y="72" width="12" height="62" fill="#5b8c5a"/>
      <ellipse cx="176" cy="82" rx="28" ry="14" fill="#3da35d"/>
      <ellipse cx="234" cy="72" rx="28" ry="14" fill="#3da35d"/>
      <text x="206" y="150" text-anchor="middle" font-size="12" fill="#124459" font-weight="700">ماء من الجذور + هواء</text>
      <path d="M90 50 L156 72" stroke="#d99a1e" stroke-width="2.5" marker-end="url(#arr-sun)"/>
      <path d="M270 84 L310 84" stroke="#1b7a52" stroke-width="3" marker-end="url(#arr-leaf)"/>
      <rect x="318" y="54" width="82" height="62" rx="10" fill="#e6f6ee" stroke="#1b7a52"/>
      <text x="359" y="80" text-anchor="middle" font-size="13" fill="#135438" font-weight="700">غذاء للنبات</text>
      <text x="359" y="100" text-anchor="middle" font-size="12" fill="#135438">+ أكسجين</text>
    </svg>`,

    magnet: `<svg viewBox="0 0 420 170" role="img" aria-label="رسم توضيحي للمغناطيس والمواد التي يجذبها">
      <rect x="8" y="8" width="404" height="154" rx="14" fill="#f6f7fb" stroke="#d2dae8"/>
      <path d="M75 45 L135 45 A40 40 0 0 1 135 125 L75 125 L75 100 L132 100 A15 15 0 0 0 132 70 L75 70 Z" fill="#c93b44" stroke="#7d1f25" stroke-width="2"/>
      <text x="92" y="62" font-size="12" fill="#fff" font-weight="700">ش</text>
      <text x="92" y="117" font-size="12" fill="#fff" font-weight="700">ج</text>
      <rect x="215" y="34" width="175" height="44" rx="10" fill="#e6f6ee" stroke="#1b7a52"/>
      <text x="302" y="61" text-anchor="middle" font-size="13" fill="#135438" font-weight="700">ينجذب: حديد ومشبك</text>
      <rect x="215" y="92" width="175" height="44" rx="10" fill="#fcebef" stroke="#a8323c"/>
      <text x="302" y="119" text-anchor="middle" font-size="13" fill="#822028" font-weight="700">لا ينجذب: خشب وبلاستيك</text>
    </svg>`,

    'food-chain': `<svg viewBox="0 0 420 170" role="img" aria-label="سلسلة غذائية: نبات ثم أرنب ثم ثعلب">
      <defs><marker id="arr-chain" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#1b5e7a"/></marker></defs>
      <rect x="8" y="8" width="404" height="154" rx="14" fill="#f4faf5" stroke="#c8e2cd"/>
      <rect x="26" y="54" width="96" height="58" rx="12" fill="#e6f6ee" stroke="#1b7a52"/>
      <text x="74" y="80" text-anchor="middle" font-size="14" fill="#135438" font-weight="700">نبات أخضر</text>
      <text x="74" y="99" text-anchor="middle" font-size="11" fill="#4b5d70">يصنع غذاءه</text>
      <path d="M126 83 L152 83" stroke="#1b5e7a" stroke-width="3" marker-end="url(#arr-chain)"/>
      <rect x="160" y="54" width="96" height="58" rx="12" fill="#fff7ec" stroke="#c26a19"/>
      <text x="208" y="80" text-anchor="middle" font-size="14" fill="#7c4209" font-weight="700">آكل عشب</text>
      <text x="208" y="99" text-anchor="middle" font-size="11" fill="#4b5d70">مثل الأرنب</text>
      <path d="M260 83 L286 83" stroke="#1b5e7a" stroke-width="3" marker-end="url(#arr-chain)"/>
      <rect x="294" y="54" width="96" height="58" rx="12" fill="#eef3f8" stroke="#1b5e7a"/>
      <text x="342" y="80" text-anchor="middle" font-size="14" fill="#124459" font-weight="700">آكل لحوم</text>
      <text x="342" y="99" text-anchor="middle" font-size="11" fill="#4b5d70">مثل الثعلب</text>
    </svg>`,

    'nile-map': `<svg viewBox="0 0 420 170" role="img" aria-label="رسم توضيحي لنهر النيل والدلتا والاتجاهات">
      <rect x="8" y="8" width="404" height="154" rx="14" fill="#f2f8fc" stroke="#c7ddec"/>
      <rect x="170" y="22" width="120" height="24" rx="6" fill="#d9eefb"/>
      <text x="230" y="38" text-anchor="middle" font-size="12" fill="#124459" font-weight="700">البحر المتوسط (شمال)</text>
      <path d="M230 150 Q222 115 232 82 L208 46 M232 82 L254 46" fill="none" stroke="#2b8cbe" stroke-width="6" stroke-linecap="round"/>
      <text x="284" y="74" font-size="12" fill="#1b7a52" font-weight="700">الدلتا (أرض زراعية)</text>
      <text x="278" y="128" font-size="12" fill="#124459" font-weight="700">الوادي (الجنوب ← الشمال)</text>
      <circle cx="66" cy="84" r="32" fill="#fff" stroke="#1b5e7a" stroke-width="2"/>
      <text x="66" y="63" text-anchor="middle" font-size="11" font-weight="700">ش</text>
      <text x="66" y="111" text-anchor="middle" font-size="11" font-weight="700">ج</text>
      <text x="90" y="88" text-anchor="middle" font-size="11" font-weight="700">شرق</text>
      <text x="42" y="88" text-anchor="middle" font-size="11" font-weight="700">غرب</text>
    </svg>`,

    compass: `<svg viewBox="0 0 420 170" role="img" aria-label="عناصر الخريطة الأساسية: عنوان ومفتاح وبوصلة">
      <rect x="8" y="8" width="404" height="154" rx="14" fill="#f5f8fb" stroke="#ccd9e6"/>
      <rect x="28" y="24" width="110" height="50" rx="10" fill="#fff" stroke="#1b5e7a"/>
      <text x="83" y="54" text-anchor="middle" font-size="13" fill="#124459" font-weight="700">عنوان الخريطة</text>
      <rect x="155" y="24" width="110" height="50" rx="10" fill="#fff" stroke="#1b7a52"/>
      <text x="210" y="54" text-anchor="middle" font-size="13" fill="#135438" font-weight="700">مفتاح الرموز</text>
      <rect x="282" y="24" width="110" height="50" rx="10" fill="#fff" stroke="#a35c14"/>
      <text x="337" y="54" text-anchor="middle" font-size="13" fill="#7c4209" font-weight="700">وردة البوصلة</text>
      <rect x="75" y="96" width="270" height="44" rx="10" fill="#e4f1f7"/>
      <text x="210" y="123" text-anchor="middle" font-size="13" fill="#124459" font-weight="700">العنوان يوضح الموضوع · المفتاح يشرح الألوان والرموز</text>
    </svg>`,

    'cause-effect': `<svg viewBox="0 0 420 170" role="img" aria-label="مخطط السبب والنتيجة">
      <defs><marker id="arr-ce" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#1b5e7a"/></marker></defs>
      <rect x="8" y="8" width="404" height="154" rx="14" fill="#f6f9fc" stroke="#cfdce8"/>
      <rect x="26" y="48" width="150" height="72" rx="12" fill="#fff7ec" stroke="#c26a19" stroke-width="2"/>
      <text x="101" y="76" text-anchor="middle" font-size="14" fill="#7c4209" font-weight="700">السبب (لماذا؟)</text>
      <text x="101" y="100" text-anchor="middle" font-size="12" fill="#4b5d70">الشيء الذي حدث أولًا</text>
      <path d="M182 84 L232 84" stroke="#1b5e7a" stroke-width="3.5" marker-end="url(#arr-ce)"/>
      <rect x="242" y="48" width="150" height="72" rx="12" fill="#e6f6ee" stroke="#1b7a52" stroke-width="2"/>
      <text x="317" y="76" text-anchor="middle" font-size="14" fill="#135438" font-weight="700">النتيجة (ما حدث؟)</text>
      <text x="317" y="100" text-anchor="middle" font-size="12" fill="#4b5d70">ما ترتّب على السبب</text>
    </svg>`,

    'steps-flow': `<svg viewBox="0 0 420 160" role="img" aria-label="خطوات متسلسلة من واحد إلى ثلاثة">
      <defs><marker id="arr-steps" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="#186b58"/></marker></defs>
      <rect x="8" y="8" width="404" height="144" rx="14" fill="#f3faf7" stroke="#c5e1d7"/>
      <rect x="24" y="46" width="106" height="68" rx="12" fill="#fff" stroke="#186b58" stroke-width="2"/>
      <text x="77" y="76" text-anchor="middle" font-size="14" fill="#104d3f" font-weight="700">١ · أول خطوة</text>
      <text x="77" y="98" text-anchor="middle" font-size="12" fill="#4b5d70">ابدأ هنا</text>
      <path d="M134 80 L151 80" stroke="#186b58" stroke-width="3" marker-end="url(#arr-steps)"/>
      <rect x="157" y="46" width="106" height="68" rx="12" fill="#fff" stroke="#186b58" stroke-width="2"/>
      <text x="210" y="76" text-anchor="middle" font-size="14" fill="#104d3f" font-weight="700">٢ · الخطوة التانية</text>
      <text x="210" y="98" text-anchor="middle" font-size="12" fill="#4b5d70">بعد ما تخلص</text>
      <path d="M267 80 L284 80" stroke="#186b58" stroke-width="3" marker-end="url(#arr-steps)"/>
      <rect x="290" y="46" width="106" height="68" rx="12" fill="#e3f4ef" stroke="#186b58" stroke-width="2"/>
      <text x="343" y="76" text-anchor="middle" font-size="14" fill="#104d3f" font-weight="700">٣ · النتيجة</text>
      <text x="343" y="98" text-anchor="middle" font-size="12" fill="#4b5d70">تمام الترتيب</text>
    </svg>`,

    'clarify-bubble': `<svg viewBox="0 0 420 160" role="img" aria-label="طلب توضيح عندما يكون الكلام غير محدد">
      <defs><marker id="arr-clar" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#186b58"/></marker></defs>
      <rect x="8" y="8" width="404" height="144" rx="14" fill="#f3f8fb" stroke="#c8dce9"/>
      <rect x="24" y="28" width="166" height="52" rx="12" fill="#fff7ec" stroke="#c26a19"/>
      <text x="107" y="59" text-anchor="middle" font-size="13" fill="#7c4209" font-weight="700">كلام عام: «هات الحاجة»</text>
      <path d="M196 54 L222 54" stroke="#186b58" stroke-width="3" marker-end="url(#arr-clar)"/>
      <rect x="230" y="28" width="166" height="52" rx="12" fill="#e3f4ef" stroke="#186b58"/>
      <text x="313" y="59" text-anchor="middle" font-size="13" fill="#104d3f" font-weight="700">سؤال ذكي: «أنهي واحدة؟»</text>
      <rect x="65" y="98" width="290" height="38" rx="10" fill="#fff" stroke="#d5e0ea"/>
      <text x="210" y="122" text-anchor="middle" font-size="13" fill="#124459" font-weight="700">السؤال عن الجزء الناقص يوفّر الوقت ويمنع الغلط</text>
    </svg>`,

    'street-safety': `<svg viewBox="0 0 420 160" role="img" aria-label="قواعد عبور الطريق بأمان: قف وانظر يمينًا ويسارًا">
      <rect x="8" y="8" width="404" height="144" rx="14" fill="#f5f8fa" stroke="#cedbe6"/>
      <rect x="24" y="42" width="110" height="74" rx="12" fill="#fcebef" stroke="#a8323c"/>
      <text x="79" y="74" text-anchor="middle" font-size="14" fill="#822028" font-weight="700">١ · قف</text>
      <text x="79" y="96" text-anchor="middle" font-size="12" fill="#4b5d70">على الرصيف</text>
      <rect x="155" y="42" width="110" height="74" rx="12" fill="#fff7ec" stroke="#c26a19"/>
      <text x="210" y="74" text-anchor="middle" font-size="14" fill="#7c4209" font-weight="700">٢ · انظر واسمع</text>
      <text x="210" y="96" text-anchor="middle" font-size="12" fill="#4b5d70">يمين وشمال</text>
      <rect x="286" y="42" width="110" height="74" rx="12" fill="#e6f6ee" stroke="#1b7a52"/>
      <text x="341" y="74" text-anchor="middle" font-size="14" fill="#135438" font-weight="700">٣ · اعبر بهدوء</text>
      <text x="341" y="96" text-anchor="middle" font-size="12" fill="#4b5d70">لما الطريق يفضى</text>
    </svg>`,

    'daily-plan': `<svg viewBox="0 0 420 160" role="img" aria-label="توازن اليوم: مسؤولية ثم وقت هواية ثم انتقال منظم">
      <rect x="8" y="8" width="404" height="144" rx="14" fill="#f4faf8" stroke="#c5e0d8"/>
      <rect x="24" y="44" width="114" height="72" rx="12" fill="#fff" stroke="#186b58"/>
      <text x="81" y="75" text-anchor="middle" font-size="13" fill="#104d3f" font-weight="700">مهمة شخصية</text>
      <text x="81" y="97" text-anchor="middle" font-size="11" fill="#4b5d70">واجب أو بيت</text>
      <rect x="153" y="44" width="114" height="72" rx="12" fill="#e3f4ef" stroke="#186b58"/>
      <text x="210" y="75" text-anchor="middle" font-size="13" fill="#104d3f" font-weight="700">هواية أو رياضة</text>
      <text x="210" y="97" text-anchor="middle" font-size="11" fill="#4b5d70">فردية أو مع ناس</text>
      <rect x="282" y="44" width="114" height="72" rx="12" fill="#fff7ec" stroke="#c26a19"/>
      <text x="339" y="75" text-anchor="middle" font-size="13" fill="#7c4209" font-weight="700">استعداد للتغيير</text>
      <text x="339" y="97" text-anchor="middle" font-size="11" fill="#4b5d70">الخطوة الجاية</text>
    </svg>`
  };

  function renderDiagram(id) {
    return diagrams[id] ? `<div class="diagram-box">${diagrams[id]}</div>` : '';
  }

  return {
    modeNames, supportNames, supportLabel, outcomeNames, contextNames,
    hasKey, findLastItem, shuffledIndices, evidenceSources, renderDiagram
  };
})();

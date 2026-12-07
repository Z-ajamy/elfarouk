// Elfarouk Egypt — Default Data, Inheritance Catalog Schema, Client Lifecycle & Geo Zones
const SPEC_TEMPLATES = {
  skins: {
    label: 'قماش وجلود (HDPE / PVC)',
    fields: [
      { key: 'gsm', label: 'وزن المتر المربع (GSM)', ph: 'مثلاً: 320 جم HDPE أو 900 جم PVC' },
      { key: 'tensile', label: 'تحمل الشد (Tensile)', ph: 'مثلاً: 3000 N/5cm' },
      { key: 'light', label: 'تمرير الضوء / الشفافية', ph: 'مثلاً: معتم 0% أو شفاف 85%' },
      { key: 'uv', label: 'مقاومة الشمس و UV', ph: 'مثلاً: طبقة PVDF / نسبة عزل UV 95%' },
      { key: 'fire', label: 'مقاومة الحريق', ph: 'مثلاً: DIN 4102 B1' },
      { key: 'thickness', label: 'السمك', ph: 'مثلاً: 0.75 مم' }
    ]
  },
  glass: {
    label: 'زجاج (فولدنج/سلايدنج/أكرديون/تربلكس)',
    fields: [
      { key: 'glassType', label: 'نوع الزجاج والنظام', ph: 'مثلاً: أكورديون معلق / فولدنج / سلايدنج / تربلكس' },
      { key: 'thickness', label: 'السمك والتركيب', ph: 'مثلاً: 10مم سيكوريت أو 3×6مم تربلكس' },
      { key: 'insulation', label: 'العزل الحراري والصوتي', ph: 'مثلاً: دبل جلاس عازل صوت وحرارة' },
      { key: 'hardware', label: 'نوع الإكسسوار والمجرى', ph: 'مثلاً: إكسسوار ستانلس / ألومنيوم ثقيل' },
      { key: 'maxHeight', label: 'أقصى ارتفاع للوح', ph: 'مثلاً: 3.2 متر' }
    ]
  },
  steel: {
    label: 'المعادن (حديد / ألومنيوم)',
    fields: [
      { key: 'section', label: 'القطاع والأبعاد', ph: 'مثلاً: 10×10 سم أو 15×15 سم' },
      { key: 'thickness', label: 'السمك', ph: 'مثلاً: 2 مم / 3 مم' },
      { key: 'weightPerM', label: 'وزن المتر الطولي (كجم/م)', ph: 'مثلاً: 6.1 كجم/م' },
      { key: 'alloy', label: 'نوع السبيكة / المعالجة', ph: 'مثلاً: مجلفن على الساخن / ألومنيوم 6063' },
      { key: 'finish', label: 'الدهان والتشطيب', ph: 'مثلاً: إلكتروستاتيك فرن' }
    ]
  },
  motors: {
    label: 'المواتير',
    fields: [
      { key: 'torque', label: 'القدرة / العزم (Nm)', ph: 'مثلاً: 120 Nm' },
      { key: 'maxArea', label: 'أقصى مساحة / وزن شد', ph: 'مثلاً: 80 م² للموتور' },
      { key: 'ip', label: 'الحماية من الماء والأتربة', ph: 'مثلاً: IP54' },
      { key: 'control', label: 'التحكم', ph: 'مثلاً: ريموت + سويتش' }
    ]
  },
  lighting: {
    label: 'الإضاءة',
    fields: [
      { key: 'watt', label: 'القدرة (وات/متر)', ph: 'مثلاً: 14.4 وات/م' },
      { key: 'kelvin', label: 'لون الإضاءة (Kelvin)', ph: 'مثلاً: 3000K ورم / 6000K أبيض' },
      { key: 'ip', label: 'مقاومة الماء (IP)', ph: 'مثلاً: IP67 خارجي' },
      { key: 'volt', label: 'الجهد الكهربائي', ph: 'مثلاً: 24V أمان' }
    ]
  },
  shutter: {
    label: 'الشاتر ومكوناته',
    fields: [
      { key: 'partType', label: 'نوع المكون', ph: 'مثلاً: شريحة / علبة / شاسيه / مجرى' },
      { key: 'slatMat', label: 'خامة الشريحة', ph: 'مثلاً: ألومنيوم محقون / صاج مجلفن / PVC' },
      { key: 'maxSpan', label: 'حد الطول الأقصى للشريحة', ph: 'مثلاً: 4.5 متر' },
      { key: 'slatWidth', label: 'عرض الشريحة', ph: 'مثلاً: 55 مم / 77 مم' },
      { key: 'perforation', label: 'نفاذية الشريحة (التهوية/الضوء)', ph: 'مثلاً: مصمت 0% / مخرم 20%' },
      { key: 'foam', label: 'نوع الفوم الداخلي', ph: 'مثلاً: بولي يوريثان عالي الكثافة / مفرغ' },
      { key: 'boxSize', label: 'حجم العلبة ونوع الشاسيه', ph: 'مثلاً: علبة 20.5 سم + شاسيه ألومنيوم' }
    ]
  },
  general: {
    label: 'عام / إكسسوارات',
    fields: [
      { key: 'dims', label: 'المقاس / الأبعاد', ph: 'اختياري' },
      { key: 'capacity', label: 'قدرة التحمل', ph: 'اختياري' }
    ]
  }
};

const FAILURE_REASON_OPTIONS = [
  { value: 'price_high', label: 'ارتفاع السعر مقارنة بميزانية العميل', icon: 'banknote', isDefault: true },
  { value: 'no_reply', label: 'تأخر الرد / العميل لا يرد', icon: 'phone-missed', isDefault: true },
  { value: 'unconvinced', label: 'فشل الإقناع / غير مقتنع بالعرض', icon: 'message-square-off', isDefault: true },
  { value: 'specs_mismatch', label: 'مقاسات أو موقع غير مناسب', icon: 'ruler', isDefault: true },
  { value: 'postponed', label: 'تأجيل المشروع لوقت لاحق', icon: 'calendar-clock', isDefault: true },
  { value: 'competitor', label: 'تعاقد مع منافس آخر', icon: 'users', isDefault: true },
  { value: 'delayed_other', label: 'سبب آخر', icon: 'help-circle', isDefault: true }
];

const DEFAULT_DATA = {
  nodes: [
    // Root Folders with inheritable Bio / Share Caption / Sales Notes / Specs Table
    {
      id: 'r_shams', parentId: null, name: 'شماسي', icon: 'umbrella', type: 'folder', starred: false,
      desc: 'جميع أنواع الشماسي الخشب والألومنيوم',
      appBio: 'جميع أنواع الشماسي الخشب والألومنيوم للمطاعم والكافيهات والفيلات.',
      shareCaption: 'شماسي الفاروق إيجيبت عالية التحمل للرياح والشمس بتشطيبات فندقية ومقاسات متعددة.',
      salesNotes: 'اسأل العميل عن مساحة القاعدة وهل يحتاج ثقل خرساني أم تثبيت مباشر.',
      specsList: [
        { key: 'wind', label: 'مقاومة الرياح والأحمال', value: 'هيكل مقوى ومفصلات خدمة شاقة', shareable: true },
        { key: 'fabric', label: 'خامة التغطية', value: 'قماش معالج ضد الشمس والمطر', shareable: true }
      ],
      materialIds: [], media: []
    },
    {
      id: 'r_domes', parentId: null, name: 'دومز', icon: 'tent', type: 'folder', starred: false,
      desc: 'القباب والخيام الهندسية',
      appBio: 'القباب والخيام الهندسية للمنتجعات والفعاليات.',
      shareCaption: 'أنظمة دومز وخيام هندسية بتصميمات عصرية وعزل حراري.',
      salesNotes: 'تحديد المساحة الكلية وطبيعة الأرضية قبل عرض التكلفة.',
      specsList: [], materialIds: [], media: []
    },
    {
      id: 'r_moving', parentId: null, name: 'تندة متحركة', icon: 'refresh-cw', type: 'folder', starred: true,
      desc: 'التند المتحركة جلد أو معدن',
      appBio: 'أنظمة التند المتحركة الكهربائية بالريموت للتراسات والحدائق والكافيهات.',
      shareCaption: 'تندة متحركة أوتوماتيك بالكامل مع تصريف مياه وإضاءة ليد مدمجة.',
      salesNotes: 'تأكد من عدم وجود مواسير أو عوائق على الواجهة عند ارتفاع التثبيت، الحد الأقصى للموتور 80 م².',
      specsList: [
        { key: 'heat', label: 'تحمل الحرارة والشمس', value: 'عزل حراري وأشعة UV حتى 95%', shareable: true },
        { key: 'control', label: 'نظام التشغيل', value: 'موتور كهربائي بريموت كنترول', shareable: true },
        { key: 'drain', label: 'تصريف الأمطار', value: 'جيتر مدمج بميل هندسي محسوب', shareable: true },
        { key: 'internal_margin_note', label: 'حد أقصى للموتور الواحد', value: '80 م² (تُقسم فوق ذلك)', shareable: false }
      ],
      materialIds: [], media: []
    },
    {
      id: 'r_fixed', parentId: null, name: 'تندة ثابتة', icon: 'pin', type: 'folder', starred: false,
      desc: 'التند الثابتة بإضاءة أو بدون',
      appBio: 'تند ثابتة بهياكل حديد معالجة وإضاءة ليد اختيارية.',
      shareCaption: 'تندة ثابتة فاخرة بهيكل معدني متين ومعالجة ضد الصدأ.',
      salesNotes: 'الإضاءة والكرانيش ترفع التكلفة بشكل ملحوظ — استفسر عن طلب العميل.',
      specsList: [], materialIds: [], media: []
    },
    {
      id: 'r_garage', parentId: null, name: 'جراشات', icon: 'car', type: 'folder', starred: false,
      desc: 'مظلات السيارات فلات وهرمي وكيرف',
      appBio: 'مظلات السيارات فلات وهرمي وكيرف لحماية من الشمس والأمطار.',
      shareCaption: 'مظلات سيارات فلات وكيرف وهرمي لحماية كاملة من الشمس والأمطار.',
      salesNotes: 'وضح للعميل خيارات التثبيت على بلتات أو قواعد خرسانية.',
      specsList: [], materialIds: [], media: []
    },
    {
      id: 'r_tensile', parentId: null, name: 'تنسايل', icon: 'network', type: 'folder', starred: false,
      desc: 'هياكل الشد الإنشائي',
      appBio: 'هياكل الشد الإنشائي للمسطحات الكبيرة والمولات والنوادي.',
      shareCaption: 'مظلات تنسايل بالشد الإنشائي بتصاميم معمارية مميزة.',
      salesNotes: 'تحتاج رسومات أبعاد دقيقة وتحديد نقاط التثبيت الحاملة.',
      specsList: [], materialIds: [], media: []
    },
    {
      id: 'r_pergola', parentId: null, name: 'برجولات', icon: 'landmark', type: 'folder', starred: false,
      desc: 'برجولات خشب وحديد وألومنيوم',
      appBio: 'برجولات خشب وحديد وألومنيوم للحدائق والروف.',
      shareCaption: 'برجولات حديثة بتشطيبات خشب وحديد وألومنيوم حسب الطلب.',
      salesNotes: 'اعرض صور سابقة الأعمال للروفات والحدائق القريبة من مساحة العميل.',
      specsList: [], materialIds: [], media: []
    },
    {
      id: 'r_shutter', parentId: null, name: 'شاتر', icon: 'grid-2x2', type: 'folder', starred: false,
      desc: 'أنظمة الشاتر والحماية',
      appBio: 'أنظمة الشاتر الألومنيوم المعزولة بالحماية الكهربائية.',
      shareCaption: 'شاتر ألومنيوم محقون فوم لعزل الحرارة والصوت والأمان الكامل.',
      salesNotes: 'انتبه لوزن الشريحة وأقصى عرض شاسيه لكل فتحة.',
      specsList: [], materialIds: [], media: []
    },
    {
      id: 'r_glass', parentId: null, name: 'زجاج', icon: 'square', type: 'folder', starred: false,
      desc: 'زجاج ثابت وفولدنج وسلايدنج وتربلكس',
      appBio: 'أنظمة الزجاج الفولدنج والسلايدنج والأكورديون والتربلكس.',
      shareCaption: 'أنظمة زجاج سيكوريت وتربلكس لتقفيل التراسات والواجهات بالكامل.',
      salesNotes: 'افحص استقامة الأرضية والسقف قبل اعتماد نظام الأكورديون المعلق.',
      specsList: [], materialIds: [], media: []
    },

    // Subfolders inheriting from parent, with clean specialization
    {
      id: 'm_skin', parentId: 'r_moving', name: 'جلد', icon: 'shield-check', type: 'folder', starred: false,
      desc: 'تند متحركة بالجلد المعزول',
      appBio: 'تند متحركة بتغطية PVC Blackout عازل تماماً للحرارة والأمطار.',
      shareCaption: 'تندة متحركة بجلد ألماني معتم Blackout عازل 100% للشمس والمطر مع إضاءة ليد.',
      materialIds: ['mat_sk_blackout', 'mat_motor_corbini'], media: []
    },
    {
      id: 'm_metal', parentId: 'r_moving', name: 'معدن', icon: 'settings', type: 'folder', starred: false,
      desc: 'تند متحركة بشرائح معدنية',
      appBio: 'تند متحركة بشرائح ألومنيوم دوارة وانزلاقية.',
      shareCaption: 'تندة متحركة بشرائح معدنية تتحكم في الإضاءة والتهوية بدقة.',
      materialIds: ['mat_st_10_3'], media: []
    },
    {
      id: 'p_lavida', parentId: 'm_skin', name: 'لافيدا', icon: 'sparkles', type: 'product', starred: true,
      desc: 'موتور كوربيني إيطالي (حد أقصى 80م²)، ميل 10سم/م، رايات كل 3.5م، ليد كل 60سم، جيتر.',
      appBio: 'أشهر أنظمة الفاروق للتند المتحركة بالجلد: موتور كوربيني إيطالي (حتى 80 م²)، ميل 10 سم/م، رايات كل 3.5 م، ليد كل 60 سم.',
      shareCaption: 'تندة لافيدا المتحركة — نظام كهربائي متكامل بجلد ألماني عازل للحرارة والأمطار مع إضاءة ليد وتصريف مياه مدمج.',
      salesNotes: 'سعر النقل للمحافظات يُضاف منفصلاً (3 نقلات للمتحرك). تأكد أن أقصى شد للموتور الواحد 80م².',
      specsList: [
        { key: 'motor', label: 'الموتور المعتمد', value: 'كوربيني إيطالي بريموت كنترول', shareable: true },
        { key: 'slope', label: 'الميل الهندسي للمياه', value: '10 سم لكل متر مع جيتر تصريف', shareable: true },
        { key: 'lighting', label: 'وحدات الإضاءة', value: 'ليد أمان 24V كل 60 سم', shareable: true },
        { key: 'bays', label: 'تقسيم الباكيات', value: 'راية حاملة كل 3.5 متر', shareable: false }
      ],
      materialIds: ['mat_sk_blackout', 'mat_st_10_3', 'mat_motor_corbini'], media: []
    },
    {
      id: 'p_arms', parentId: 'm_skin', name: 'أذرع', icon: 'move-horizontal', type: 'product', starred: false,
      desc: 'تحسب بالمتر الطولي، أقصى رمية 3 متر.',
      appBio: 'تندة أذرع مفصلية بدون أعمدة أمامية — تُحسب بالمتر الطولي وأقصى بروز 3 متر.',
      shareCaption: 'تندة أذرع مفصلية كهربائية أو يدوية لتظليل الواجهات والبلكونات بدون أعمدة أرضية.',
      salesNotes: 'التثبيت يحتاج حائط خرساني أو كمرة حاملة تتحمل عزم الشد.',
      materialIds: ['mat_sk_blackout', 'mat_motor_arms'], media: []
    },
    {
      id: 'p_1action', parentId: 'm_metal', name: 'وان أكشن', icon: 'sliders-horizontal', type: 'product', starred: false,
      desc: 'تندة معدنية متحركة، الحد الأدنى للحساب 16م².',
      appBio: 'تندة معدنية بشرائح ألومنيوم متحركة، الحد الأدنى للحساب 16 م².',
      materialIds: ['mat_st_10_3'], media: []
    },
    {
      id: 'p_2action', parentId: 'm_metal', name: '2 أكشن', icon: 'layers', type: 'product', starred: false,
      desc: 'تندة معدنية بحركتين (انزلاق ودوران).',
      appBio: 'تندة معدنية بحركتين (انزلاق ودوران للشرائح).',
      materialIds: ['mat_st_15_3'], media: []
    },

    // Inside تندة ثابتة
    {
      id: 'p_fix_light', parentId: 'r_fixed', name: 'تندة ثابتة جلد بإضاءة', icon: 'lightbulb', type: 'product', starred: false,
      desc: 'ثابت بكرانيش وإضاءة مدمجة.',
      materialIds: ['mat_sk_blackout', 'mat_st_10_2'], media: []
    },
    {
      id: 'p_fix_nolight', parentId: 'r_fixed', name: 'تندة ثابتة جلد بدون إضاءة', icon: 'umbrella', type: 'product', starred: false,
      desc: 'هيكل حديد ثابت وجلد عازل بدون وحدات إضاءة.',
      materialIds: ['mat_sk_blackout', 'mat_st_10_2'], media: []
    },

    // Inside جراشات
    {
      id: 'p_gar_flat', parentId: 'r_garage', name: 'جراشات فلات', icon: 'ruler', type: 'product', starred: false,
      desc: 'تصميم مسطح عملي لمواقف السيارات.',
      materialIds: ['mat_st_10_3'], media: []
    },
    {
      id: 'p_gar_curve', parentId: 'r_garage', name: 'جراشات هرمي وكيرف', icon: 'tent', type: 'product', starred: false,
      desc: 'تصميم هرمي أو مقوس لتصريف المياه ومظهر جمالي.',
      materialIds: ['mat_st_15_3'], media: []
    },

    // Inside شماسي
    { id: 'sh_wood', parentId: 'r_shams', name: 'خشب', icon: 'layers', type: 'folder', starred: false, desc: 'شماسي خشب عادي وكانتليفر', materialIds: [], media: [] },
    { id: 'sh_alu', parentId: 'r_shams', name: 'ألومنيوم', icon: 'wrench', type: 'folder', starred: false, desc: 'شماسي ألومنيوم عادي وكانتليفر', materialIds: [], media: [] },
    { id: 'sh_w_33', parentId: 'sh_wood', name: 'شمسية خشب 3×3', icon: 'umbrella', type: 'product', starred: false, desc: 'عادي (مربعة 10,500 / مثمنة 10,000) | كانتليفر (مربعة 18,500 / مثمنة 18,000)', salesNotes: 'القاعدة الخرسانية تُحتسب حسب الاختيار.', materialIds: [], media: [] },
    { id: 'sh_w_44', parentId: 'sh_wood', name: 'شمسية خشب 4×4', icon: 'umbrella', type: 'product', starred: false, desc: 'عادي (مربعة 12,800 / مثمنة 12,300) | كانتليفر (مربعة 23,500 / مثمنة 23,000)', materialIds: [], media: [] }
  ],
  materialGroups: [
    {
      id: 'mg_skins', name: 'قماش والجلود', icon: 'layers', specType: 'skins', starred: true,
      items: [
        { id: 'mat_sk_hdpe', name: 'قماش HDPE شبكي', icon: 'network', priceMethod: 'm2', cost: 260, warranty: '7 سنوات', manufacturer: 'Gale Pacific', origin: 'أستراليا', note: 'مقاوم للشمس والرياح ويسمح بمرور الهواء', specs: { gsm: '340 جم/م²', uv: 'عزل UV حتى 95%' }, starred: false, media: [] },
        { id: 'mat_sk_blackout', name: 'PVC Blackout معتم', icon: 'shield-check', priceMethod: 'm2', cost: 420, warranty: '5 سنوات', manufacturer: 'Sattler / Mehler', origin: 'ألمانيا', note: 'عازل كامل للشمس والحرارة', specs: { gsm: '850 جم/م²', light: 'معتم 0% Blockout', uv: 'طبقة PVDF مزدوجة' }, starred: false, media: [] },
        { id: 'mat_sk_clear', name: 'PVC شفاف', icon: 'grid-2x2', priceMethod: 'm2', cost: 480, warranty: 'سنتان', manufacturer: 'Achilles', origin: 'اليابان / الصين', note: 'ضمان سنتين فقط وبيصفر مع الوقت', specs: { thickness: '0.80 مم', light: 'شفاف 85%' }, starred: false, media: [] }
      ]
    },
    {
      id: 'mg_glass', name: 'زجاج', icon: 'square', specType: 'glass', starred: false,
      items: [
        { id: 'mat_gl_acc', name: 'زجاج أكورديون معلق', icon: 'door-open', priceMethod: 'm2', cost: 5200, warranty: '3 سنوات', manufacturer: '', origin: 'تركي / مصري', note: 'بدون مجرى أرضي لسهولة الحركة', specs: { glassType: 'أكورديون معلق', thickness: '10 مم سيكوريت' }, starred: false, media: [] },
        { id: 'mat_gl_slide', name: 'زجاج سلايدنج', icon: 'move-horizontal', priceMethod: 'm2', cost: 3400, warranty: '3 سنوات', manufacturer: '', origin: 'مصري', note: 'انزلاق سلس مع عزل أتربة', specs: { glassType: 'سلايدنج', thickness: '10 مم سيكوريت' }, starred: false, media: [] },
        { id: 'mat_gl_fold', name: 'زجاج فولدنج', icon: 'grid-2x2', priceMethod: 'm2', cost: 3600, warranty: '3 سنوات', manufacturer: '', origin: 'تركي / مصري', note: 'فتح كامل للمساحة', specs: { glassType: 'فولدنج', thickness: '10 مم سيكوريت' }, starred: false, media: [] },
        { id: 'mat_gl_tri', name: 'زجاج تربلكس (3×6مم)', icon: 'shield-check', priceMethod: 'm2', cost: 4500, warranty: '5 سنوات', manufacturer: 'Saint-Gobain / محلي', origin: 'فرنسا / مصر', note: '3 طبقات زجاج وسيليكون وزجاج', specs: { glassType: 'تربلكس مقاوم للكسر', thickness: '3 طبقات × 6 مم', insulation: 'عزل حراري وصوتي عالي' }, starred: false, media: [] }
      ]
    },
    {
      id: 'mg_steel', name: 'المعادن', icon: 'building-2', specType: 'steel', starred: false,
      items: [
        { id: 'mat_st_10_2', name: 'علب حديد 10×10 سمك 2 مم', icon: 'wrench', priceMethod: 'kg', cost: 52, warranty: '10 سنوات', manufacturer: 'حديد عز / السويس', origin: 'مصر', note: 'للمساحات الصغيرة والمتوسطة', specs: { section: '10×10 سم', thickness: '2 مم', weightPerM: '6.1 كجم/م' }, starred: false, media: [] },
        { id: 'mat_st_10_3', name: 'علب حديد 10×10 سمك 3 مم', icon: 'layers', priceMethod: 'kg', cost: 52, warranty: '10 سنوات', manufacturer: 'حديد عز', origin: 'مصر', note: 'أحمال عالية ومقاومة رياح', specs: { section: '10×10 سم', thickness: '3 مم', weightPerM: '8.9 كجم/م' }, starred: false, media: [] },
        { id: 'mat_st_15_3', name: 'علب حديد 15×15 سمك 3 مم', icon: 'landmark', priceMethod: 'kg', cost: 54, warranty: '10 سنوات', manufacturer: 'حديد عز', origin: 'مصر', note: 'للجمالون والبحور الكبيرة', specs: { section: '15×15 سم', thickness: '3 مم' }, starred: false, media: [] }
      ]
    },
    {
      id: 'mg_motors', name: 'المواتير', icon: 'settings', specType: 'motors', starred: false,
      items: [
        { id: 'mat_motor_corbini', name: 'موتور كوربيني إيطالي', icon: 'zap', priceMethod: 'unit', cost: 18500, warranty: '5 سنوات', manufacturer: 'Corbini', origin: 'إيطاليا', note: 'أقصى شد 80 م² للموتور الواحد', specs: { maxArea: '80 م²', ip: 'IP54' }, starred: false, media: [] },
        { id: 'mat_motor_arms', name: 'موتور أذرع / ستاير', icon: 'plug', priceMethod: 'unit', cost: 9500, warranty: '3 سنوات', manufacturer: 'Somfy / Dooya', origin: 'فرنسا / الصين', note: 'مخصص للأذرع والستاير', specs: { ip: 'IP44' }, starred: false, media: [] }
      ]
    },
    {
      id: 'mg_light', name: 'الإضاءة', icon: 'lightbulb', specType: 'lighting', starred: false,
      items: [
        { id: 'mat_led_strip', name: 'شريحة ألومنيوم + ليد خارجي', icon: 'sun', priceMethod: 'unit', cost: 180, warranty: 'سنتان', manufacturer: 'Philips / Osram', origin: 'ألمانيا / الصين', note: 'كل 60 سم موازية للجيتر', specs: { ip: 'IP67 ضد الماء', volt: '24V' }, starred: false, media: [] }
      ]
    },
    {
      id: 'mg_shutter', name: 'الشاتر', icon: 'grid-2x2', specType: 'shutter', starred: false,
      items: [
        { id: 'mat_sh_slat55', name: 'شريحة شاتر ألومنيوم 55مم محقون فوم', icon: 'ruler', priceMethod: 'm2', cost: 950, warranty: '5 سنوات', manufacturer: 'Aluprof / محلي', origin: 'بولندا / مصر', note: 'عزل حراري وصوتي ممتاز', specs: { partType: 'شريحة', slatMat: 'ألومنيوم محقون', maxSpan: '3.8 متر', slatWidth: '55 مم', perforation: 'مصمت 0%', foam: 'بولي يوريثان عالي الكثافة' }, starred: false, media: [] },
        { id: 'mat_sh_box20', name: 'علبة شاتر + شاسيه 20.5 سم', icon: 'package', priceMethod: 'unit', cost: 650, warranty: '5 سنوات', manufacturer: '', origin: 'مصر / تركيا', note: 'تستوعب ارتفاعات حتى 3 متر', specs: { partType: 'علبة وشاسيه', boxSize: '20.5 سم + شاسيه ألومنيوم' }, starred: false, media: [] }
      ]
    }
  ],
  pricingNodes: [
    // 3 Root Folders
    { id: 'pr_general', parentId: null, rootType: 'general', name: 'السعر العام', icon: 'tag', type: 'folder', starred: true, desc: '' },
    { id: 'pr_custom', parentId: null, rootType: 'custom', name: 'التسعير المخصص', icon: 'wrench', type: 'folder', starred: false, desc: '' },
    { id: 'pr_ready', parentId: null, rootType: 'ready', name: 'الجاهز (إكسيل)', icon: 'file-spreadsheet', type: 'folder', starred: false, desc: '' },

    // General Pricing Subfolders & Items
    { id: 'pg_shams', parentId: 'pr_general', rootType: 'general', name: 'الشماسي', icon: 'umbrella', type: 'folder', starred: false },
    { id: 'pg_tenda', parentId: 'pr_general', rootType: 'general', name: 'التند والبرجولات', icon: 'refresh-cw', type: 'folder', starred: true },
    { id: 'pg_glass', parentId: 'pr_general', rootType: 'general', name: 'الزجاج والستاير', icon: 'square', type: 'folder', starred: false },
    { id: 'pg_extra', parentId: 'pr_general', rootType: 'general', name: 'تنسايل وبانل ولوجو', icon: 'network', type: 'folder', starred: false },

    { id: 'gp_lavida', parentId: 'pg_tenda', rootType: 'general', name: 'لافيدا متحرك', icon: 'sparkles', type: 'general_item', calcId: 'lavida_m', starred: true },
    { id: 'gp_wire', parentId: 'pg_tenda', rootType: 'general', name: 'واير جلد', icon: 'sliders-horizontal', type: 'general_item', calcId: 'wire', starred: false },
    { id: 'gp_claro', parentId: 'pg_tenda', rootType: 'general', name: 'ثابت كلارو', icon: 'tent', type: 'general_item', calcId: 'claro', starred: false },
    { id: 'gp_fix_nl', parentId: 'pg_tenda', rootType: 'general', name: 'ثابت جلد بدون إضاءة', icon: 'umbrella', type: 'general_item', calcId: 'fixed_nolight', starred: false },
    { id: 'gp_fix_l', parentId: 'pg_tenda', rootType: 'general', name: 'ثابت بكرانيش وإضاءة', icon: 'lightbulb', type: 'general_item', calcId: 'fixed_light', starred: false },
    { id: 'gp_arms', parentId: 'pg_tenda', rootType: 'general', name: 'أذرع (متر طولي)', icon: 'move-horizontal', type: 'general_item', calcId: 'arms', starred: false },
    { id: 'gp_fc', parentId: 'pg_tenda', rootType: 'general', name: 'فول كاسيت (4م / 5م)', icon: 'package', type: 'general_item', calcId: 'fc_group', starred: false },
    { id: 'gp_1act', parentId: 'pg_tenda', rootType: 'general', name: 'وان أكشن', icon: 'sliders-horizontal', type: 'general_item', calcId: 'one_action', starred: false },

    { id: 'gp_shams_all', parentId: 'pg_shams', rootType: 'general', name: 'حاسبة الشماسي (خشب/ألومنيوم)', icon: 'umbrella', type: 'general_item', calcId: 'shams_group', starred: true },
    { id: 'gp_glass_all', parentId: 'pg_glass', rootType: 'general', name: 'جميع أنواع الزجاج', icon: 'square', type: 'general_item', calcId: 'glass_group', starred: false },
    { id: 'gp_curtain_all', parentId: 'pg_glass', rootType: 'general', name: 'الستاير (PVC / Face View / كلارو)', icon: 'grid-2x2', type: 'general_item', calcId: 'curtain_group', starred: false },

    { id: 'gp_tensile', parentId: 'pg_extra', rootType: 'general', name: 'تنسايل', icon: 'network', type: 'general_item', calcId: 'tensile', starred: false },
    { id: 'gp_panel', parentId: 'pg_extra', rootType: 'general', name: 'بانل', icon: 'layers', type: 'general_item', calcId: 'panel', starred: false },
    { id: 'gp_logo', parentId: 'pg_extra', rootType: 'general', name: 'لوجو (1,000/قطعة)', icon: 'bookmark', type: 'general_item', calcId: 'logo', starred: false },

    // Custom Sheet Templates
    {
      id: 'pc_lavida_gable', parentId: 'pr_custom', rootType: 'custom', name: 'لافيدا جمالون 6×6', icon: 'file-text', type: 'custom_item', starred: true,
      linkedProductId: 'p_lavida',
      config: {
        areaLabel: '6 × 6 م', areaM2: 36, margin: 50,
        lines: [
          { matId: 'mat_sk_blackout', title: 'الجلد العلوي', matName: 'PVC Blackout معتم', priceMethod: 'm2', calcMode: 'm2', qty: 38, factor: 1, defaultPrice: 420, unitPrice: 420 },
          { matId: 'mat_sk_clear', title: 'الجلد الجانبي (فرنشا)', matName: 'PVC شفاف', priceMethod: 'm2', calcMode: 'm2', qty: 12, factor: 1, defaultPrice: 480, unitPrice: 480 },
          { matId: 'mat_st_10_2', title: '4 أعمدة طول العمود 3م', matName: 'علب حديد 10×10 سمك 2 مم', priceMethod: 'kg', calcMode: 'meters_kg', qty: 12, factor: 6.1, defaultPrice: 52, unitPrice: 80 },
          { matId: 'mat_st_10_3', title: '4 بلتات تثبيت (الواحدة 12 كجم)', matName: 'علب حديد 10×10 سمك 3 مم', priceMethod: 'kg', calcMode: 'count_kg', qty: 4, factor: 12, defaultPrice: 52, unitPrice: 85 },
          { matId: 'mat_motor_corbini', title: 'موتور كوربيني إيطالي', matName: 'موتور كوربيني إيطالي', priceMethod: 'unit', calcMode: 'unit', qty: 1, factor: 1, defaultPrice: 18500, unitPrice: 18500 }
        ]
      }
    },

    // Ready Excel Archive
    {
      id: 'pr_xl_sample', parentId: 'pr_ready', rootType: 'ready', name: 'شيت أسعار استرشادي (مثال)', icon: 'file-spreadsheet', type: 'excel_item', starred: false,
      fileName: 'Elfarouk_Sample_Pricing.xlsx',
      sheets: [
        {
          name: 'ملخص الأسعار',
          rows: [
            ['المنتج', 'الوحدة', 'السعر القياسي', 'بلتات', 'أعمدة', 'ملاحظات'],
            ['لافيدا متحرك (20-50م²)', 'م²', '4,000', '3,800', '4,200', '+30,000 لكل موتور (حد أقصى 80م²)'],
            ['لافيدا متحرك (>50م²)', 'م²', '3,800', '3,600', '4,000', 'تقسم أجزاء متساوية فوق 80م²'],
            ['واير جلد (<20م²)', 'م²', '2,200', '2,000', '2,400', 'ضرب المساحة الفعلية'],
            ['واير جلد (20-50م²)', 'م²', '2,000', '1,800', '2,200', 'شامل التركيب'],
            ['تنسايل', 'م²', '1,400', '1,000', '1,800', 'أسعار تثبيت خاصة'],
            ['وان أكشن', 'م²', '11,000', '-', '-', 'حد أدنى للحساب 16م²']
          ]
        },
        {
          name: 'النقل والمحافظات',
          rows: [
            ['المنطقة', 'سعر النقلة', 'المتحرك (3 نقلات)', 'الثابت (نقلتين)'],
            ['القاهرة والجيزة', '0', '0', '0'],
            ['العين السخنة', '2,000', '6,000', '4,000'],
            ['الساحل / الإسكندرية / أسوان', '5,000', '15,000', '10,000']
          ]
        }
      ]
    }
  ],
  clientStatuses: [
    { id: 'st_follow', name: 'متابعة', color: 'amber' },
    { id: 'st_inspect', name: 'معاينة', color: 'blue' },
    { id: 'st_factory', name: 'في المصنع', color: 'purple' },
    { id: 'st_install', name: 'جاري التركيب', color: 'blue' },
    { id: 'st_done', name: 'تم التنفيذ', color: 'emerald' },
    { id: 'st_fail', name: 'فشل التعاقد', color: 'red' },
    { id: 'st_old', name: 'عميل قديم', color: 'zinc' }
  ],
  clients: [
    {
      id: 'c_1', name: 'م. أحمد الشريف (كافيه أرابيكا)', phone: '01001234567', area: 'الشيخ زايد',
      statusId: 'st_follow', model: 'لافيدا متحرك (بلاك أوت)', projectArea: '36 م²', pricePerM2: '4,000 ج.م', discount: '5,000 ج.م', agreedPrice: '169,000 ج.م', pricingIds: ['pc_lavida_gable'],
      createdAt: 1764300000000, createdAtUtc: '2025-11-28T03:20:00.000Z', updatedAt: 1764700000000,
      logs: [
        { id: 'l_0_c1', date: '2025-11-28', createdAt: 1764298000000, createdAtUtc: '2025-11-28T02:46:40.000Z', isInitialCreationLog: true, starred: false, type: 'created', text: 'تم تسجيل إنشاء ملف العميل', file: null, audio: null, media: null },
        { id: 'l_1', date: '2026-11-28', createdAt: 1764300000000, starred: true, type: 'text', text: 'اتفاق مبدئي: تراس 6×5م لافيدا متحرك جلد بلاك أوت + 2 عمود و2 بلتة.', file: null, audio: null, media: null },
        { id: 'l_2', date: '2026-12-01', createdAt: 1764600000000, starred: false, type: 'text', text: 'تم إرسال الكوتيشن وجاري انتظار الدفعة المقدمة.', file: { name: 'Quotation_Arabica.pdf', size: '420 KB', dataUrl: '' }, audio: null, media: null }
      ]
    },
    {
      id: 'c_2', name: 'د. كريم محمود (فيلا ميفيدا)', phone: '01229876543', area: 'التجمع الخامس',
      statusId: 'st_old', model: 'واير جلد (على بلتات)', projectArea: '45 م²', pricePerM2: '1,800 ج.م', discount: '0 ج.م', agreedPrice: '81,000 ج.م', pricingIds: [],
      createdAt: 1760000000000, createdAtUtc: '2025-10-09T08:53:20.000Z', updatedAt: 1764200000000,
      logs: [
        { id: 'l_0_c2', date: '2025-10-09', createdAt: 1759999000000, createdAtUtc: '2025-10-09T08:36:40.000Z', isInitialCreationLog: true, starred: false, type: 'created', text: 'تم تسجيل إنشاء ملف العميل', file: null, audio: null, media: null },
        { id: 'l_3', date: '2026-10-03', createdAt: 1760000000000, starred: false, type: 'text', text: 'تم تركيب واير جلد 45 م² وتسليم الموقع بالكامل.', file: null, audio: null, media: null }
      ]
    }
  ],
  marketingLeads: [],
  failureReasons: [],
  calendarReminders: [],
  portfolio: [
    { id: 'w_1', title: 'برجولة لافيدا متحرك 8×5م', client: 'كافيه روف 9', area: 'الشيخ زايد', address: 'أركان بلازا - الشيخ زايد', model: 'لافيدا متحرك', projectArea: '40 م²', date: '2026-11-14', price: '186,000 ج.م (شامل موتور وبلتات)', notes: 'جلد بلاك أوت ألماني + حديد 10×10 3مم + إضاءة ليد', mapsUrl: '', productId: 'p_lavida', clientId: 'c_1', pricingId: 'pc_lavida_gable', media: [] },
    { id: 'w_2', title: 'تندة لافيدا + زجاج فولدنج', client: 'مطعم الشامي', area: 'التجمع الأول', address: 'محور مصطفى كامل - التجمع الأول', model: 'لافيدا + زجاج فولدنج', projectArea: '55 م²', date: '2026-10-22', price: '265,000 ج.م', notes: 'تغطية كاملة للتراس الخارجي على بلتات', mapsUrl: '', productId: 'p_lavida', clientId: null, pricingId: null, media: [] },
    { id: 'w_3', title: 'تغطية شمسية كانتليفر + ستاير PVC', client: 'مطعم المرسى', area: 'الساحل الشمالي', address: 'مراسي - سيدي عبد الرحمن', model: 'كانتليفر ألومنيوم + PVC', projectArea: '64 م²', date: '2026-08-19', price: '245,000 ج.م (شامل نقل الساحل)', notes: 'مقاوم للرطوبة والرياح البحرية', mapsUrl: '', media: [] }
  ],
  tombstones: [],
  nearbyMap: {
    'أكتوبر': ['الشيخ زايد', 'حدائق الأهرام', 'الهرم'],
    'الشيخ زايد': ['أكتوبر', 'المهندسين'],
    'مدينتي': ['التجمع', 'الشروق', 'الرحاب'],
    'التجمع': ['الرحاب', 'مدينتي', 'المعادي']
  }
};

const EGYPT_GEO_ZONES = [
  { name: 'التجمع الخامس', aliases: ['التجمع 5', 'خامس', 'القاهرة الجديدة', 'التجمع', 'ميفيدا', 'كايرو فيستيفال', 'شارع التسعين', 'التسعين'], lat: 30.0074, lng: 31.4913 },
  { name: 'التجمع الأول', aliases: ['التجمع 1', 'اول', 'مصطفى كامل', 'الياسمين', 'البنفسج'], lat: 30.0585, lng: 31.4586 },
  { name: 'التجمع الثالث', aliases: ['التجمع 3', 'ثالث', 'ارابيلا', 'القطامية'], lat: 29.9850, lng: 31.4300 },
  { name: 'الرحاب', aliases: ['مدينة الرحاب'], lat: 30.0609, lng: 31.4950 },
  { name: 'مدينتي', aliases: ['مدينتى'], lat: 30.0826, lng: 31.6486 },
  { name: 'الشروق', aliases: ['مدينة الشروق'], lat: 30.1219, lng: 31.6060 },
  { name: 'المستقبل سيتي', aliases: ['مدينة المستقبل', 'المستقبل'], lat: 30.1100, lng: 31.6850 },
  { name: 'العاصمة الإدارية', aliases: ['العاصمة', 'العاصمه'], lat: 30.0131, lng: 31.7320 },
  { name: 'بدر', aliases: ['مدينة بدر'], lat: 30.1360, lng: 31.7150 },
  { name: 'مدينة نصر', aliases: ['مدينه نصر', 'عباس العقاد', 'مكرم عبيد'], lat: 30.0511, lng: 31.3656 },
  { name: 'مصر الجديدة', aliases: ['مصر الجديده', 'هليوبوليس', 'الكوربة', 'روكسي', 'النزهة', 'النزهه', 'شيراتون'], lat: 30.0897, lng: 31.3280 },
  { name: 'العبور', aliases: ['مدينة العبور'], lat: 30.2280, lng: 31.4790 },
  { name: 'المعادي', aliases: ['المعادى', 'دجلة المعادي', 'زهراء المعادي'], lat: 29.9602, lng: 31.2569 },
  { name: 'المقطم', aliases: ['الهضبة الوسطى', 'الهضبه'], lat: 30.0155, lng: 31.3095 },
  { name: 'وسط البلد', aliases: ['التحرير', 'جاردن سيتي', 'الزمالك'], lat: 30.0444, lng: 31.2357 },
  { name: 'المهندسين', aliases: ['الدقي', 'الدقى', 'العجوزة', 'العجوزه'], lat: 30.0561, lng: 31.2001 },
  { name: 'الهرم', aliases: ['فيصل', 'حدائق الأهرام', 'حدايق الاهرام', 'الرماية'], lat: 29.9870, lng: 31.1480 },
  { name: 'الشيخ زايد', aliases: ['زايد', 'أركان', 'اركان', 'بيفرلي هيلز', 'زايد الجديدة'], lat: 30.0394, lng: 30.9810 },
  { name: '6 أكتوبر', aliases: ['اكتوبر', 'أكتوبر', 'السادس من اكتوبر', 'مول العرب', 'مول مصر', 'الحصري'], lat: 29.9600, lng: 30.9220 },
  { name: 'حدائق أكتوبر', aliases: ['حدايق اكتوبر'], lat: 29.9150, lng: 30.9600 },
  { name: 'الإسكندرية', aliases: ['اسكندرية', 'اسكندريه', 'سموحة', 'سان ستيفانو', 'العجمي', 'سيدي جابر'], lat: 31.2001, lng: 29.9187 },
  { name: 'الساحل الشمالي', aliases: ['الساحل', 'مراسي', 'سيدي عبد الرحمن', 'العلمين', 'مارينا', 'هاسيندا', 'أمواج'], lat: 30.9700, lng: 28.7500 },
  { name: 'مرسى مطروح', aliases: ['مطروح'], lat: 31.3543, lng: 27.2373 },
  { name: 'العين السخنة', aliases: ['السخنة', 'السخنه', 'الجلالة', 'بورتو السخنة'], lat: 29.5933, lng: 32.3370 },
  { name: 'الغردقة', aliases: ['الغردقه', 'الجونة', 'الجونه', 'سهل حشيش'], lat: 27.2579, lng: 33.8116 },
  { name: 'شرم الشيخ', aliases: ['شرم', 'دهب'], lat: 27.9158, lng: 34.3299 },
  { name: 'المنصورة', aliases: ['المنصوره', 'الدقهلية'], lat: 31.0409, lng: 31.3785 },
  { name: 'طنطا', aliases: ['الغربية'], lat: 30.7865, lng: 31.0004 },
  { name: 'الإسماعيلية', aliases: ['الاسماعيليه'], lat: 30.5965, lng: 32.2715 },
  { name: 'بورسعيد', aliases: ['بور فؤاد'], lat: 31.2653, lng: 32.3019 },
  { name: 'السويس', aliases: [], lat: 29.9668, lng: 32.5498 },
  { name: 'أسيوط', aliases: ['اسيوط'], lat: 27.1809, lng: 31.1837 },
  { name: 'الأقصر', aliases: ['الاقصر'], lat: 25.6872, lng: 32.6396 },
  { name: 'أسوان', aliases: ['اسوان'], lat: 24.0889, lng: 32.8998 }
];

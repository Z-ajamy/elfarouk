# مشروع مدير المبيعات والمشاريع (Capacitor Android APK)

تقدر تبني ملف الـ `.apk` وتنزله على موبايلك من **VSCode فقط بدون Android Studio** مجاناً عن طريق GitHub Actions:

1. فك الضغط وافتح المجلد في VSCode.
2. ارفع المشروع على مستودع خاص (Private Repo) على حسابك في GitHub.
3. ادخل على تبويب **Actions** في GitHub، وشغّل Workflow باسم **Build Android APK** (أو هيشتغل تلقائي مع أي Push).
4. بعد دقيقتين هينزل لك ملف `ShadeManager-APK`، حمله وسطبه مباشرة على موبايلك الأندرويد.

## الملفات الموجودة:
- `www/index.html`: واجهة التطبيق الكاملة (شجرة المنتجات، مجموعات المكونات، التسعير السريع والتفصيلي، العملاء والتسجيل الصوتي، سابقة الأعمال بالمناطق القريبة، النسخ الاحتياطي).
- `package.json`: مكتبات Capacitor + SQLite + Filesystem + Voice Recorder + Share.
- `.github/workflows/build-apk.yml`: ملف بناء الـ APK السحابي المجاني.

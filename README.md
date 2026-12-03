# Elfarouk Egypt — تطبيق المبيعات والمشاريع (v2)

## هيكل المشروع المعياري (سهل التعديل في VSCode):
- `www/index.html` — هيكل الواجهة الرئيسي
- `www/css/app.css` — التنسيقات والدارك/لايت مود
- `www/js/data.js` — البيانات الافتراضية وقوالب المواصفات وخريطة مناطق مصر
- `www/js/storage.js` — الحفظ الدائم في `Documents/ElfaroukEgypt/db.json` + التصدير والاستيراد (دمج/استبدال)
- `www/js/nav.js` — دعم زر الرجوع في أندرويد (Back Button Stack)
- `www/js/media.js` — ضغط الصور، تخزين الفيديو في IndexedDB، مشغّل الفيديو الحديث، والمشاركة
- `www/js/products.js` — كتالوج المنتجات
- `www/js/materials.js` — الماتيريالز (بالكيلو / بالمتر² / بالمتر الطولي / بالوحدة)
- `www/js/pricing.js` — التسعير العام، المخصص المرن، وعارض الإكسيل
- `www/js/clients.js` — إدارة العملاء والمتابعة
- `www/js/portfolio.js` — سابقة الأعمال والبحث الجغرافي الذكي
- `www/js/app.js` — تهيئة التطبيق والتبويبات

## التحديث والرفع على GitHub لبناء الـ APK:
فك ضغط `elfarouk-egypt-v2.zip` جوه مجلد الريبو `elfarouk/` ثم نفّذ:
```bash
git add .
git commit -m "v2 modular offline architecture + persistent storage + back button + linear meter"
git push
```

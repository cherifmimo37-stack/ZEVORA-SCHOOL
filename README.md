# ZEVORA SCHOOL
مدرسة رقمية جزائرية متكاملة تحت علامة ZEVORA.

## الحالة الحالية
النسخة الحالية هي **MVP تأسيسي قيد التطوير**. تتضمن:
- واجهة تلميذ عربية RTL متجاوبة بأسلوب Cartoon-inspired.
- خادم Express ونقاط API أولية.
- مصادقة بالبريد وكلمة المرور، كلمات المرور مجزأة بـ bcrypt، وجلسة JWT داخل HttpOnly cookie.
- أدوار: مدير، أستاذ، تلميذ، ولي.
- موافقة الإدارة على حسابات الأساتذة.
- مخطط PostgreSQL للأقسام والمواد والدورات والدروس والواجبات والتسليمات والحصص والإعلانات والمدفوعات وسجل التدقيق.
- API أولية لإدارة الحسابات والدورات والواجبات والإعلانات.
- GitHub Actions للتحقق من صياغة JavaScript والاختبارات.

## تشغيل محلي
1. ثبّت Node.js 20 أو أحدث.
2. انسخ `.env.example` إلى `.env` واملأ المتغيرات.
3. أنشئ قاعدة PostgreSQL وشغّل `database/schema.sql`.
4. نفّذ `npm install`.
5. نفّذ `npm start` ثم افتح `http://localhost:10000`.

## متغيرات البيئة
- `DATABASE_URL`: رابط PostgreSQL.
- `JWT_SECRET`: سر عشوائي طويل (32 حرفاً على الأقل).
- `ADMIN_SETUP_KEY`: مفتاح سري قوي لتهيئة أول مدير.
- `APP_ORIGIN`: عنوان الموقع (للتوثيق والإعدادات المستقبلية).
- `PORT`: المنفذ؛ Render يمرره تلقائياً.

## إنشاء أول مدير
بعد تشغيل الخادم وقاعدة البيانات، أرسل POST إلى `/api/setup/administrator` مرة واحدة مع JSON:
```json
{
  "setupKey": "القيمة المطابقة لـ ADMIN_SETUP_KEY",
  "fullName": "مدير المدرسة",
  "email": "admin@example.com",
  "password": "كلمة مرور قوية لا تقل عن 10 أحرف"
}
```
هذا المسار يعمل فقط إذا لم يكن هناك أي حساب مدير. احتفظ بمفتاح التهيئة خارج المستودع ولا تشاركه.

## API المتاحة مبدئياً
- `GET /api/health`, `GET /api/catalog`
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/courses`
- `POST /api/teacher/courses`
- `POST /api/teacher/courses/:courseId/lessons`
- `POST /api/teacher/courses/:courseId/assignments`
- `GET /api/student/assignments`, `POST /api/student/assignments/:assignmentId/submit`
- `GET /api/admin/overview`, `GET /api/admin/users`, `PATCH /api/admin/users/:userId/status`
- `POST /api/admin/classrooms`, `POST /api/admin/announcements`, `GET /api/announcements`
- `PATCH /api/teacher/courses/:courseId/status`, `GET /api/courses/:courseId/lessons`
- `GET /api/student/parent-code`, `GET /api/student/parent-requests`, `PATCH /api/student/parent-requests/:requestId`
- `POST /api/parent/link-requests`, `GET /api/parent/children`

## تحديث قاعدة بيانات موجودة
إذا كنت قد طبّقت المخطط السابق بالفعل، نفّذ ملفات `database/migrations/` بالترتيب بدلاً من إعادة إنشاء قاعدة البيانات.

## صفحات الواجهة
- `/` الصفحة الرئيسية وفضاء التلميذ التجريبي.
- `/login.html` التسجيل وتسجيل الدخول.
- `/workspace.html` مساحة العمل حسب الدور.
- `/setup-admin.html` إنشاء المدير الأول مرة واحدة.

## ما لم يكتمل بعد
- ربط واجهة التلميذ فعلياً بالـ API، وإنشاء واجهات الأستاذ والولي والمدير.
- ربط حساب الولي بالأبناء بموافقة موثقة.
- الجداول والحضور والدرجات وكشوف النقاط الكاملة.
- دمج مزود حصص مباشرة وتخزين فيديو موثوق.
- بوابة دفع متاحة قانونياً وتقنياً في الجزائر.
- استكمال اختبارات أمنية ووظيفية، وسياسة خصوصية وشروط استخدام وحماية بيانات القاصرين.
- تطبيق Android وملف APK.

**لا تستخدم بيانات طلاب حقيقية أو تفتح التسجيل العام قبل إكمال اختبارات الأمان والخصوصية.** القيم الظاهرة في واجهة التلميذ تجريبية وليست سجلات فعلية.

## النشر
يمكن نشر الخادم كـ Node Web Service على Render أو مزود Node.js آخر مع PostgreSQL. أضف متغيرات البيئة في لوحة الاستضافة، ثم نفّذ schema.sql على قاعدة البيانات. لا ترفع ملف `.env` إلى GitHub.

## الملكية
ZEVORA SCHOOL — مشروع ZEVORA.

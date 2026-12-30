# ZEVORA SCHOOL

منصة تعليمية عربية RTL تحت علامة ZEVORA، تستهدف التلاميذ والأساتذة والأولياء وإدارة المدرسة.

## الروابط
- الموقع: https://zevora-school.onrender.com
- تسجيل الدخول: https://zevora-school.onrender.com/login.html
- سياسة الخصوصية: https://zevora-school.onrender.com/privacy.html
- شروط الاستخدام: https://zevora-school.onrender.com/terms.html
- GitHub: https://github.com/cherifmimo37-stack/ZEVORA-SCHOOL

## الوظائف الموجودة في النسخة الحالية
- حسابات مدير وأستاذ وولي، مع تسجيل دخول بجلسة JWT داخل HttpOnly cookie.
- موافقة المدير على حسابات الأساتذة، وإدارة تفعيل/إيقاف الحسابات.
- إنشاء حسابات التلاميذ من فضاء الولي فقط، مع تأكيد صريح لموافقة الولي وتسجيل سجل موافقة قابل للتدقيق.
- ربط حساب ولي بتلميذ موجود بعد تسجيل موافقة الولي وموافقة التلميذ.
- إنشاء الدورات ونشرها، وإضافة الدروس والروابط التعليمية والواجبات.
- إرسال التلميذ لإجاباته، وتصحيح الأستاذ وإرجاع العلامات والملاحظات.
- جدولة الحصص بروابط HTTPS خارجية.
- إنشاء الأقسام الدراسية، تسجيل التلاميذ فيها حسب المستوى والسعة، وربط الدورات بقسم محدد أو بالمستوى كاملاً.
- إعلانات حسب الجمهور.
- ملخص متابعة الواجبات للأولياء.
- تغيير كلمة المرور من داخل مساحة العمل مع إبطال الجلسات السابقة، وإبطال جلسات الحساب عند إيقافه أو إعادة تفعيله.
- PWA أساسية وصفحات شروط الاستخدام والخصوصية.
- اختبارات لصحة الخادم والتحقق من المدخلات وتحليل JavaScript المضمّن في الواجهات.

## الأدوار
- **المدير:** إحصائيات، مراجعة طلبات الأساتذة، إدارة الحسابات، إنشاء الأقسام، والإعلانات.
- **الأستاذ:** إنشاء دورات ودروس وواجبات، جدولة حصص، وتصحيح إجابات التلاميذ.
- **الولي:** إنشاء حسابات الأبناء بموافقته، ربط حساب موجود، ومتابعة مؤشرات الواجبات.
- **التلميذ:** الدروس والدورات والواجبات وإرسال الإجابات ومشاهدة العلامات وملاحظات الأستاذ.

## التشغيل المحلي
1. Node.js 20 أو أحدث.
2. انسخ `.env.example` إلى `.env`.
3. أضف `DATABASE_URL` و`JWT_SECRET` (32 حرفاً عشوائياً على الأقل) و`ADMIN_SETUP_KEY` (مفتاح تهيئة مؤقت قوي).
4. نفّذ `npm install`.
5. نفّذ `npm start` وافتح `http://localhost:10000`.
6. أنشئ أول مدير مرة واحدة عبر `/setup-admin.html` ثم غيّر أو عطّل مفتاح التهيئة فوراً.

## الاختبارات
- `npm run check`
- `npm test`

GitHub Actions يشغّل الاختبارات تلقائياً عند التحديث.

## API الأساسية
- `GET /api/health`, `GET /api/catalog`
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/change-password`
- `POST /api/setup/administrator` (تهيئة أول مدير فقط)
- `GET /api/courses`, `GET /api/courses/:courseId/lessons`
- `GET /api/teacher/classrooms`, `POST /api/teacher/courses`, `PATCH /api/teacher/courses/:courseId/status`
- `POST /api/teacher/courses/:courseId/lessons`, `POST /api/teacher/courses/:courseId/assignments`
- `GET /api/teacher/submissions`, `PATCH /api/teacher/submissions/:submissionId/grade`
- `POST /api/teacher/courses/:courseId/sessions`, `GET /api/sessions`, `PATCH /api/teacher/sessions/:sessionId/status`
- `GET /api/student/assignments`, `POST /api/student/assignments/:assignmentId/submit`
- `GET /api/student/parent-code`, `GET /api/student/parent-requests`, `PATCH /api/student/parent-requests/:requestId`
- `POST /api/parent/children`, `POST /api/parent/link-requests`, `GET /api/parent/children`
- `GET /api/admin/overview`, `GET /api/admin/users`, `PATCH /api/admin/users/:userId/status`
- `GET /api/admin/classrooms`, `POST /api/admin/classrooms`, `GET /api/admin/classrooms/:classroomId/students`, `POST /api/admin/classrooms/:classroomId/enrollments`, `DELETE /api/admin/classrooms/:classroomId/enrollments/:studentId`
- `POST /api/admin/announcements`, `GET /api/announcements`

## قاعدة البيانات
- المخطط الرئيسي: `database/schema.sql` ويُطبق بصورة idempotent عند بدء الخادم.
- التحديثات القديمة: `database/migrations/` بالترتيب، بما فيها سجل موافقة الولي وإصدار الجلسة.
- جدول `guardian_consents` يسجل نسخة نص الموافقة وتاريخها وهوية الولي والتلميذ وبيانات تقنية للتدقيق.
- خذ نسخة احتياطية قبل أي تعديل يدوي على قاعدة البيانات.

## حدود النسخة الحالية — لا تُخفَ عن المستخدم
- لا توجد بوابة دفع إلكتروني مفعلة.
- الحصص تعتمد على روابط خارجية؛ لا يوجد بث فيديو أو تسجيلات مستضافة داخل المنصة.
- لا يوجد حالياً نظام بريد إلكتروني للتحقق أو استعادة كلمة المرور.
- لا توجد بعد واجهة حذف ذاتي للحسابات أو آلية نهائية لمدد الاحتفاظ بالبيانات.
- لا توجد بعد تطبيق Android/APK؛ المتاح موقع ويب وPWA أساسية.
- لا توجد بعد منظومة حضور وغياب، اختبارات إلكترونية كاملة، كشوف نقاط رسمية، أو إشعارات دفعية.
- الحسابات والوظائف الأساسية تحتاج اختبار قبول يدوي شامل لكل دور على بيانات اختبار قبل استقبال مستخدمين حقيقيين.

## الخصوصية والمتطلبات القانونية
المنصة تتعامل مع بيانات قاصرين. مسودة سياسة الخصوصية توضح أن حساب التلميذ يُنشأ من فضاء الولي بموافقة مسجلة، لكن ذلك وحده لا يثبت الامتثال القانوني. قبل الإطلاق العام يجب مراجعة القانون الجزائري رقم 18-07 المعدل بالقانون 25-11 (2025)، وتحديد الجهة المسؤولة ووسيلة الاتصال، وتقييم أثر المعالجة، ومدد الاحتفاظ، وحقوق أصحاب البيانات، ومتطلبات الهيئة الوطنية، والنقل الدولي للبيانات. قاعدة البيانات الحالية مستضافة على Render في فرانكفورت؛ لا تستخدم بيانات أطفال حقيقية قبل إتمام التقييم القانوني والأمني.

## النشر
خدمة Node على Render:
- Build: `npm install`
- Start: `npm start`
- Health check: `/api/health`
- متغيرات البيئة: `DATABASE_URL`, `JWT_SECRET`, `ADMIN_SETUP_KEY`, `NODE_ENV`

الخطة المجانية مؤقتة وليست ضمان استضافة دائمة. راقب انتهاء صلاحية قاعدة البيانات المجانية وخذ نسخاً احتياطية قبل أي ترقية أو نقل.

## الملكية
ZEVORA SCHOOL — مشروع ZEVORA.

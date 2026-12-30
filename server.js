require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { Pool } = require('pg');

const app = express();
const PORT = Number(process.env.PORT || 10000);
const JWT_SECRET = process.env.JWT_SECRET || '';
const isProduction = process.env.NODE_ENV === 'production';
const pool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction ? { rejectUnauthorized: false } : undefined,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
}) : null;

app.set('trust proxy', 1); // Render's single trusted reverse-proxy hop
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/assets', express.static(path.join(__dirname, 'assets'), { maxAge: '7d' }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
const clean = value => String(value ?? '').trim();
const validEmail = value => clean(value).length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(value));
const validPassword = value => typeof value === 'string' && value.length >= 10 && value.length <= 128;
const VALID_GRADES = ['الأولى ابتدائي','الثانية ابتدائي','الثالثة ابتدائي','الرابعة ابتدائي','الخامسة ابتدائي','الأولى متوسط','الثانية متوسط','الثالثة متوسط','الرابعة متوسط','الأولى ثانوي','الثانية ثانوي','الثالثة ثانوي'];
const GUARDIAN_CONSENT_TEXT = 'أقرّ أنني الولي القانوني وأوافق على إنشاء حساب التلميذ ومعالجة بياناته التعليمية وفق سياسة الخصوصية.';
const validHttpsUrl = value => { if (!value) return true; try { return new URL(value).protocol === 'https:'; } catch { return false; } };
const safeUser = row => ({ id: row.id, fullName: row.full_name, email: row.email, phone: row.phone, role: row.role, status: row.status, gradeLevel: row.grade_level, createdAt: row.created_at });

function requireDatabase(req, res, next) {
  if (!pool) return res.status(503).json({ error: 'قاعدة البيانات غير مهيأة. أضف DATABASE_URL.' });
  next();
}
function signToken(user) {
  if (JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
  return jwt.sign({ sub: user.id, role: user.role, sv: Number(user.session_version || 0) }, JWT_SECRET, { expiresIn: '7d', issuer: 'zevora-school' });
}
function setAuthCookie(res, token) {
  res.cookie('zs_session', token, { httpOnly: true, secure: isProduction, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000, path: '/' });
}
async function requireAuth(req, res, next) {
  const token = req.cookies.zs_session || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'يرجى تسجيل الدخول.' });
  let decoded;
  try { decoded = jwt.verify(token, JWT_SECRET, { issuer: 'zevora-school' }); }
  catch { return res.status(401).json({ error: 'انتهت الجلسة. سجل الدخول من جديد.' }); }
  if (!pool) return res.status(503).json({ error: 'قاعدة البيانات غير مهيأة.' });
  try {
    const account = await pool.query('SELECT role,status,session_version FROM users WHERE id=$1',[decoded.sub]);
    if (!account.rowCount || account.rows[0].status !== 'active' || account.rows[0].role !== decoded.role || Number(account.rows[0].session_version) !== Number(decoded.sv || 0)) {
      return res.status(401).json({ error: 'الحساب غير نشط أو انتهت صلاحيته.' });
    }
    req.auth = { id: decoded.sub, role: decoded.role };
    next();
  } catch (error) { next(error); }
}
const allow = (...roles) => (req, res, next) => roles.includes(req.auth.role) ? next() : res.status(403).json({ error: 'ليست لديك صلاحية لهذا الإجراء.' });
async function currentUser(req, res, next) {
  try {
    const result = await pool.query('SELECT * FROM users WHERE id=$1', [req.auth.id]);
    if (!result.rowCount || result.rows[0].status !== 'active') return res.status(401).json({ error: 'الحساب غير متاح.' });
    req.user = result.rows[0]; next();
  } catch (error) { next(error); }
}
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.get('/api/health', asyncRoute(async (req, res) => {
  if (!pool) return res.status(503).json({ ok:false, app:'ZEVORA SCHOOL', database:'not_configured' });
  await pool.query('SELECT 1');
  res.json({ ok:true, app:'ZEVORA SCHOOL', database:'connected', time:new Date().toISOString() });
}));
app.get('/api/catalog', (req, res) => res.json({
  grades: ['الأولى ابتدائي','الثانية ابتدائي','الثالثة ابتدائي','الرابعة ابتدائي','الخامسة ابتدائي','الأولى متوسط','الثانية متوسط','الثالثة متوسط','الرابعة متوسط','الأولى ثانوي','الثانية ثانوي','الثالثة ثانوي'],
  roles: [{ id:'teacher',label:'أستاذ'},{id:'parent',label:'ولي' }]
}));

app.post('/api/auth/register', requireDatabase, authLimiter, asyncRoute(async (req, res) => {
  const fullName = clean(req.body.fullName), email = clean(req.body.email).toLowerCase();
  const phone = clean(req.body.phone) || null, password = req.body.password;
  const role = clean(req.body.role), gradeLevel = clean(req.body.gradeLevel) || null;
  if (fullName.length < 3 || fullName.length > 120) return res.status(400).json({ error: 'الاسم يجب أن يكون بين 3 و120 حرفاً.' });
  if (!validEmail(email)) return res.status(400).json({ error: 'البريد الإلكتروني غير صحيح.' });
  if (!validPassword(password)) return res.status(400).json({ error: 'كلمة المرور يجب ألا تقل عن 10 أحرف.' });
  if (role === 'student') return res.status(403).json({ error: 'حساب التلميذ ينشئه ولي الأمر من فضائه بعد الموافقة على معالجة بياناته.' });
  if (!['teacher','parent'].includes(role)) return res.status(400).json({ error: 'نوع الحساب غير مسموح.' });
  if (role === 'student' && !VALID_GRADES.includes(gradeLevel)) return res.status(400).json({ error: 'اختر مستوى دراسياً صحيحاً.' });
  const hash = await bcrypt.hash(password, 12);
  const status = role === 'teacher' ? 'pending' : 'active';
  try {
    const result = await pool.query(
      'INSERT INTO users(full_name,email,phone,password_hash,role,status,grade_level) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [fullName,email,phone,hash,role,status,role === 'student' ? gradeLevel : null]
    );
    const user = result.rows[0];
    if (status === 'active') setAuthCookie(res, signToken(user));
    res.status(201).json({ user: safeUser(user), message: status === 'pending' ? 'تم استلام طلب الأستاذ، وسيتم تفعيله بعد مراجعة الإدارة.' : 'تم إنشاء الحساب بنجاح.' });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'هذا البريد مسجل من قبل.' });
    throw error;
  }
}));
app.post('/api/auth/login', requireDatabase, authLimiter, asyncRoute(async (req, res) => {
  const email = clean(req.body.email).toLowerCase(), password = req.body.password;
  if (!validEmail(email) || typeof password !== 'string') return res.status(400).json({ error: 'أدخل البريد وكلمة المرور بشكل صحيح.' });
  const result = await pool.query('SELECT * FROM users WHERE email=$1', [email]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
  if (user.status === 'pending') return res.status(403).json({ error: 'حسابك قيد مراجعة الإدارة.' });
  if (user.status !== 'active') return res.status(403).json({ error: 'هذا الحساب موقوف أو غير مفعل.' });
  setAuthCookie(res, signToken(user));
  res.json({ user: safeUser(user) });
}));
app.post('/api/auth/change-password', requireDatabase, authLimiter, requireAuth, currentUser, asyncRoute(async(req,res)=>{
  const currentPassword=req.body.currentPassword, newPassword=req.body.newPassword;
  if(typeof currentPassword!=='string' || !validPassword(newPassword)) return res.status(400).json({error:'أدخل كلمة المرور الحالية وكلمة مرور جديدة لا تقل عن 10 أحرف.'});
  if(!(await bcrypt.compare(currentPassword,req.user.password_hash))) return res.status(403).json({error:'كلمة المرور الحالية غير صحيحة.'});
  if(currentPassword===newPassword) return res.status(400).json({error:'اختر كلمة مرور مختلفة عن الحالية.'});
  const hash=await bcrypt.hash(newPassword,12);
  await pool.query('UPDATE users SET password_hash=$1,updated_at=NOW(),session_version=session_version+1 WHERE id=$2 RETURNING session_version',[hash,req.auth.id]);
  const version=await pool.query('SELECT session_version FROM users WHERE id=$1',[req.auth.id]);
  req.user.session_version=version.rows[0].session_version;
  await pool.query("INSERT INTO audit_logs(actor_id,action,target_type,target_id) VALUES($1,'password_changed','user',$2)",[req.auth.id,String(req.auth.id)]);
  setAuthCookie(res,signToken(req.user));
  res.json({ok:true,message:'تم تغيير كلمة المرور بنجاح.'});
}));
app.post('/api/auth/logout', (req,res) => { res.clearCookie('zs_session', { path:'/' }); res.json({ ok:true }); });
app.get('/api/auth/me', requireDatabase, requireAuth, asyncRoute(async (req,res) => {
  const result = await pool.query('SELECT * FROM users WHERE id=$1 AND status=$2',[req.auth.id,'active']);
  if (!result.rowCount) return res.status(401).json({ error:'الحساب غير متاح.' });
  res.json({ user:safeUser(result.rows[0]) });
}));

// One-time bootstrap: succeeds only while no administrator exists.
app.post('/api/setup/administrator', requireDatabase, authLimiter, asyncRoute(async (req,res) => {
  const setupKey = process.env.ADMIN_SETUP_KEY;
  const suppliedKey = Buffer.from(clean(req.body.setupKey));
  const expectedKey = Buffer.from(setupKey || '');
  if (!setupKey || setupKey.length < 20 || suppliedKey.length !== expectedKey.length || !crypto.timingSafeEqual(suppliedKey, expectedKey)) {
    return res.status(403).json({ error:'مفتاح التهيئة غير صحيح.' });
  }
  const count = await pool.query("SELECT COUNT(*)::int AS count FROM users WHERE role='admin'");
  if (count.rows[0].count > 0) return res.status(409).json({ error:'تم إنشاء مدير بالفعل. استخدم لوحة الإدارة.' });
  const fullName=clean(req.body.fullName), email=clean(req.body.email).toLowerCase(), password=req.body.password;
  if (fullName.length<3 || !validEmail(email) || !validPassword(password)) return res.status(400).json({error:'تحقق من الاسم والبريد وكلمة المرور (10 أحرف على الأقل).'});
  const hash=await bcrypt.hash(password,12);
  const result=await pool.query("INSERT INTO users(full_name,email,password_hash,role,status) VALUES($1,$2,$3,'admin','active') RETURNING *",[fullName,email,hash]);
  setAuthCookie(res,signToken(result.rows[0]));
  res.status(201).json({user:safeUser(result.rows[0]),message:'تم إنشاء حساب المدير الأول.'});
}));

app.get('/api/courses', requireDatabase, requireAuth, currentUser, asyncRoute(async (req,res) => {
  const params = [];
  let where = "c.status='published'";
  if (req.user.role === 'teacher') { where = 'c.teacher_id=$1'; params.push(req.user.id); }
  if (req.user.role === 'student') { params.push(req.user.grade_level || '',req.user.id); where += ' AND c.grade_level=$1 AND (c.classroom_id IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.classroom_id=c.classroom_id AND e.student_id=$2))'; }
  const result = await pool.query(`SELECT c.id,c.title,c.description,c.grade_level,c.created_at,u.full_name AS teacher_name,s.name AS subject_name,s.icon AS subject_icon FROM courses c JOIN users u ON u.id=c.teacher_id LEFT JOIN subjects s ON s.id=c.subject_id WHERE ${where} ORDER BY c.created_at DESC`,params);
  res.json({courses:result.rows});
}));
app.get('/api/courses/:courseId/lessons', requireDatabase, requireAuth, currentUser, asyncRoute(async(req,res)=>{
  const result=await pool.query(`SELECT l.id,l.title,l.summary,l.video_url,l.resource_url,l.sort_order
  FROM lessons l JOIN courses c ON c.id=l.course_id
  WHERE c.id=$1 AND ((c.teacher_id=$2 AND $3='teacher') OR $3='admin' OR (c.status='published' AND l.published=TRUE AND c.grade_level=$4 AND (c.classroom_id IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.classroom_id=c.classroom_id AND e.student_id=$2))))
  ORDER BY l.sort_order,l.created_at`,[req.params.courseId,req.user.id,req.user.role,req.user.grade_level||'']);
  res.json({lessons:result.rows});
}));
app.get('/api/teacher/classrooms', requireDatabase, requireAuth, allow('teacher'), asyncRoute(async(req,res)=>{
  const result=await pool.query("SELECT id,name,grade_level,academic_year FROM classrooms WHERE status='active' ORDER BY grade_level,name");
  res.json({classrooms:result.rows});
}));
app.post('/api/teacher/courses', requireDatabase, requireAuth, allow('teacher'), currentUser, asyncRoute(async(req,res)=>{
  const title=clean(req.body.title), description=clean(req.body.description), grade=clean(req.body.gradeLevel), subjectId=clean(req.body.subjectId)||null, classroomId=clean(req.body.classroomId)||null;
  if(title.length<3 || title.length>180 || description.length>10000 || !VALID_GRADES.includes(grade)) return res.status(400).json({error:'أدخل عنوان الدورة واختر مستوى دراسياً صحيحاً.'});
  if(classroomId){
    const classroom=await pool.query("SELECT id FROM classrooms WHERE id=$1 AND grade_level=$2 AND status='active'",[classroomId,grade]);
    if(!classroom.rowCount)return res.status(400).json({error:'القسم المحدد غير نشط أو لا يطابق المستوى الدراسي.'});
  }
  const result=await pool.query('INSERT INTO courses(title,description,subject_id,teacher_id,grade_level,classroom_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[title,description,subjectId,req.user.id,grade,classroomId]);
  res.status(201).json({course:result.rows[0]});
}));
app.patch('/api/teacher/courses/:courseId/status', requireDatabase, requireAuth, allow('teacher'), currentUser, asyncRoute(async(req,res)=>{
  const status=clean(req.body.status);
  if(!['draft','published','archived'].includes(status)) return res.status(400).json({error:'حالة الدورة غير صالحة.'});
  const result=await pool.query('UPDATE courses SET status=$1 WHERE id=$2 AND teacher_id=$3 RETURNING id,title,status',[status,req.params.courseId,req.user.id]);
  if(!result.rowCount) return res.status(404).json({error:'الدورة غير موجودة.'});
  res.json({course:result.rows[0]});
}));
app.post('/api/teacher/courses/:courseId/lessons', requireDatabase, requireAuth, allow('teacher'), currentUser, asyncRoute(async(req,res)=>{
  const title=clean(req.body.title), summary=clean(req.body.summary);
  if(title.length<3 || title.length>180 || summary.length>10000 || !validHttpsUrl(req.body.videoUrl) || !validHttpsUrl(req.body.resourceUrl)) return res.status(400).json({error:'تحقق من عنوان الدرس والملخص وروابط HTTPS.'});
  const result=await pool.query(`INSERT INTO lessons(course_id,title,summary,video_url,resource_url,sort_order,published)
  SELECT c.id,$2,$3,$4,$5,$6,$7 FROM courses c WHERE c.id=$1 AND c.teacher_id=$8 RETURNING *`,
  [req.params.courseId,title,summary,req.body.videoUrl||null,req.body.resourceUrl||null,Number(req.body.sortOrder)||0,req.body.published===true,req.user.id]);
  if(!result.rowCount) return res.status(404).json({error:'الدورة غير موجودة أو لا تملك صلاحية تعديلها.'});
  res.status(201).json({lesson:result.rows[0]});
}));
app.post('/api/teacher/courses/:courseId/assignments', requireDatabase, requireAuth, allow('teacher'), currentUser, asyncRoute(async(req,res)=>{
  const title=clean(req.body.title), instructions=clean(req.body.instructions), maxScore=Number(req.body.maxScore||20);
  if(title.length<3 || title.length>180 || instructions.length>10000 || !Number.isFinite(maxScore) || maxScore<=0 || maxScore>100) return res.status(400).json({error:'تحقق من عنوان الواجب والتعليمات والدرجة القصوى (حتى 100).'});
  if(req.body.dueAt && Number.isNaN(Date.parse(req.body.dueAt))) return res.status(400).json({error:'تاريخ آخر أجل غير صحيح.'});
  const result=await pool.query(`INSERT INTO assignments(course_id,title,instructions,due_at,max_score,published)
  SELECT c.id,$2,$3,$4,$5,$6 FROM courses c WHERE c.id=$1 AND c.teacher_id=$7 RETURNING *`,
  [req.params.courseId,title,instructions,req.body.dueAt||null,maxScore,Boolean(req.body.published),req.user.id]);
  if(!result.rowCount) return res.status(404).json({error:'الدورة غير موجودة أو لا تملك صلاحية تعديلها.'});
  res.status(201).json({assignment:result.rows[0]});
}));
app.get('/api/student/assignments', requireDatabase, requireAuth, allow('student'), currentUser, asyncRoute(async(req,res)=>{
  const result=await pool.query(`SELECT a.id,a.title,a.instructions,a.due_at,a.max_score,c.title AS course_title,s.name AS subject_name,
  sub.id AS submission_id,sub.score,sub.feedback,sub.submitted_at
  FROM assignments a JOIN courses c ON c.id=a.course_id LEFT JOIN subjects s ON s.id=c.subject_id
  LEFT JOIN submissions sub ON sub.assignment_id=a.id AND sub.student_id=$1
  WHERE a.published=TRUE AND c.status='published' AND c.grade_level=$2 AND (c.classroom_id IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.classroom_id=c.classroom_id AND e.student_id=$1)) ORDER BY a.due_at NULLS LAST`,[req.user.id,req.user.grade_level||'']);
  res.json({assignments:result.rows});
}));
app.post('/api/student/assignments/:assignmentId/submit', requireDatabase, requireAuth, allow('student'), currentUser, asyncRoute(async(req,res)=>{
  const answer=clean(req.body.answer);
  if(answer.length<1 || answer.length>20000) return res.status(400).json({error:'اكتب إجابتك (حتى 20 ألف حرف).'});
  const result=await pool.query(`INSERT INTO submissions(assignment_id,student_id,answer_text)
  SELECT a.id,$2,$3 FROM assignments a JOIN courses c ON c.id=a.course_id
  WHERE a.id=$1 AND a.published=TRUE AND c.status='published' AND c.grade_level=$4 AND (c.classroom_id IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.classroom_id=c.classroom_id AND e.student_id=$2))
  ON CONFLICT(assignment_id,student_id) DO UPDATE SET answer_text=EXCLUDED.answer_text,submitted_at=NOW()
  WHERE submissions.graded_at IS NULL
  RETURNING id,assignment_id,submitted_at`,[req.params.assignmentId,req.user.id,answer,req.user.grade_level||'']);
  if(!result.rowCount){
    const graded=await pool.query(`SELECT sub.graded_at FROM submissions sub JOIN assignments a ON a.id=sub.assignment_id JOIN courses c ON c.id=a.course_id WHERE a.id=$1 AND sub.student_id=$2 AND a.published=TRUE AND c.status='published' AND c.grade_level=$3 AND (c.classroom_id IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.classroom_id=c.classroom_id AND e.student_id=$2))`,[req.params.assignmentId,req.user.id,req.user.grade_level||'']);
    if(graded.rowCount && graded.rows[0].graded_at) return res.status(409).json({error:'تم تصحيح هذا الواجب. لا يمكن تعديل الإجابة بعد التصحيح.'});
    return res.status(404).json({error:'الواجب غير موجود أو غير متاح.'});
  }
  res.status(201).json({submission:result.rows[0]});
}));

// Parent-child access is granted only after the student explicitly approves the request.
app.get('/api/student/parent-code', requireDatabase, requireAuth, allow('student'), asyncRoute(async(req,res)=>{
  let result=await pool.query('SELECT parent_link_code FROM users WHERE id=$1',[req.auth.id]);
  let code=result.rows[0]?.parent_link_code;
  if(!code){
    for(let attempt=0;attempt<5 && !code;attempt++){
      const candidate=crypto.randomBytes(4).toString('hex').toUpperCase();
      try{const saved=await pool.query('UPDATE users SET parent_link_code=$1 WHERE id=$2 AND parent_link_code IS NULL RETURNING parent_link_code',[candidate,req.auth.id]);code=saved.rows[0]?.parent_link_code;if(!code){const again=await pool.query('SELECT parent_link_code FROM users WHERE id=$1',[req.auth.id]);code=again.rows[0]?.parent_link_code;}}catch(e){if(e.code!=='23505')throw e;}
    }
  }
  if(!code)return res.status(503).json({error:'تعذر إنشاء رمز الربط. حاول مجدداً.'});
  res.json({code});
}));
app.post('/api/parent/children', requireDatabase, requireAuth, allow('parent'), asyncRoute(async(req,res)=>{
  const fullName=clean(req.body.fullName), email=clean(req.body.email).toLowerCase(), password=req.body.password, grade=clean(req.body.gradeLevel);
  if(fullName.length<3 || fullName.length>120 || !validEmail(email) || !validPassword(password) || !VALID_GRADES.includes(grade))
    return res.status(400).json({error:'تحقق من اسم التلميذ والبريد وكلمة المرور والمستوى الدراسي.'});
  if(req.body.guardianConsent!==true) return res.status(400).json({error:'يجب تأكيد أنك الولي القانوني وموافقتك الصريحة قبل إنشاء الحساب.'});
  const hash=await bcrypt.hash(password,12), client=await pool.connect();
  try{
    await client.query('BEGIN');
    const created=await client.query("INSERT INTO users(full_name,email,password_hash,role,status,grade_level) VALUES($1,$2,$3,'student','active',$4) RETURNING *",[fullName,email,hash,grade]);
    const student=created.rows[0];
    await client.query('INSERT INTO parent_student(parent_id,student_id) VALUES($1,$2)',[req.auth.id,student.id]);
    await client.query("INSERT INTO guardian_consents(parent_id,student_id,consent_text_version,consent_text,ip_address,user_agent) VALUES($1,$2,'2026-12-v1',$3,$4,$5)",[req.auth.id,student.id,GUARDIAN_CONSENT_TEXT,req.ip,clean(req.get('user-agent')).slice(0,500)]);
    await client.query("INSERT INTO audit_logs(actor_id,action,target_type,target_id,metadata) VALUES($1,'guardian_consent_recorded','student',$2,$3)",[req.auth.id,student.id,JSON.stringify({consentTextVersion:'2026-12-v1'})]);
    await client.query('COMMIT');
    res.status(201).json({student:safeUser(student),message:'تم إنشاء حساب التلميذ وربطه بحسابك.'});
  }catch(error){
    await client.query('ROLLBACK');
    if(error.code==='23505') return res.status(409).json({error:'هذا البريد الإلكتروني مستخدم بالفعل.'});
    throw error;
  }finally{client.release();}
}));
app.post('/api/parent/link-requests', requireDatabase, requireAuth, allow('parent'), asyncRoute(async(req,res)=>{
  const code=clean(req.body.code).toUpperCase();
  if(!/^[A-F0-9]{8}$/.test(code))return res.status(400).json({error:'رمز الربط غير صالح.'});
  if(req.body.guardianConsent!==true)return res.status(400).json({error:'أكد أولاً أنك الولي القانوني وموافقتك على معالجة بيانات التلميذ.'});
  const found=await pool.query("SELECT id FROM users WHERE parent_link_code=$1 AND role='student' AND status='active'",[code]);
  if(!found.rowCount)return res.status(404).json({error:'لم يتم العثور على تلميذ بهذا الرمز.'});
  const studentId=found.rows[0].id;
  const linked=await pool.query('SELECT 1 FROM parent_student WHERE parent_id=$1 AND student_id=$2',[req.auth.id,studentId]);
  if(linked.rowCount)return res.status(409).json({error:'هذا التلميذ مرتبط بحسابك بالفعل.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("INSERT INTO parent_link_requests(parent_id,student_id,status) VALUES($1,$2,'pending') ON CONFLICT(parent_id,student_id) DO UPDATE SET status=CASE WHEN parent_link_requests.status='rejected' THEN 'pending' ELSE parent_link_requests.status END,created_at=NOW()",[req.auth.id,studentId]);
    await client.query("INSERT INTO guardian_consents(parent_id,student_id,consent_text_version,consent_text,ip_address,user_agent) VALUES($1,$2,'2026-12-v1',$3,$4,$5) ON CONFLICT(parent_id,student_id) DO UPDATE SET consent_text_version=EXCLUDED.consent_text_version,consent_text=EXCLUDED.consent_text,consented_at=NOW(),ip_address=EXCLUDED.ip_address,user_agent=EXCLUDED.user_agent",[req.auth.id,studentId,GUARDIAN_CONSENT_TEXT,req.ip,clean(req.get('user-agent')).slice(0,500)]);
    await client.query('COMMIT');
    res.status(201).json({message:'تم تسجيل موافقتك وإرسال طلب الربط. لن تظهر بيانات التلميذ قبل موافقته.'});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));
app.get('/api/student/parent-requests', requireDatabase, requireAuth, allow('student'), asyncRoute(async(req,res)=>{
  const result=await pool.query("SELECT r.id,r.status,r.created_at,u.full_name AS parent_name,u.email AS parent_email FROM parent_link_requests r JOIN users u ON u.id=r.parent_id WHERE r.student_id=$1 AND r.status='pending' ORDER BY r.created_at DESC",[req.auth.id]);
  res.json({requests:result.rows});
}));
app.patch('/api/student/parent-requests/:requestId', requireDatabase, requireAuth, allow('student'), asyncRoute(async(req,res)=>{
  const decision=clean(req.body.decision);
  if(!['approve','reject'].includes(decision))return res.status(400).json({error:'القرار غير صالح.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const found=await client.query("SELECT id,parent_id,student_id FROM parent_link_requests WHERE id=$1 AND student_id=$2 AND status='pending' FOR UPDATE",[req.params.requestId,req.auth.id]);
    if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'طلب الربط غير موجود أو تمت مراجعته.'});}
    const request=found.rows[0], status=decision==='approve'?'approved':'rejected';
    await client.query('UPDATE parent_link_requests SET status=$1,reviewed_at=NOW() WHERE id=$2',[status,request.id]);
    if(decision==='approve')await client.query('INSERT INTO parent_student(parent_id,student_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[request.parent_id,request.student_id]);
    await client.query('COMMIT');
    res.json({status,message:decision==='approve'?'تمت الموافقة وربط حساب الولي.':'تم رفض طلب الربط.'});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));
app.get('/api/parent/children', requireDatabase, requireAuth, allow('parent'), asyncRoute(async(req,res)=>{
  const result=await pool.query(`SELECT u.id,u.full_name,u.grade_level,
  (SELECT COUNT(*)::int FROM assignments a JOIN courses c ON c.id=a.course_id WHERE a.published=TRUE AND c.status='published' AND c.grade_level=u.grade_level AND (c.classroom_id IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.classroom_id=c.classroom_id AND e.student_id=u.id))) AS available_assignments,
  (SELECT COUNT(*)::int FROM submissions s JOIN assignments a ON a.id=s.assignment_id JOIN courses c ON c.id=a.course_id WHERE s.student_id=u.id AND a.published=TRUE AND c.status='published' AND c.grade_level=u.grade_level AND (c.classroom_id IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.classroom_id=c.classroom_id AND e.student_id=u.id))) AS submitted_assignments
  FROM parent_student ps JOIN users u ON u.id=ps.student_id WHERE ps.parent_id=$1 ORDER BY u.full_name`,[req.auth.id]);
  res.json({children:result.rows});
}));

// Teacher assessment workflow: teachers can only review work submitted to their own courses.
app.get('/api/teacher/submissions', requireDatabase, requireAuth, allow('teacher'), asyncRoute(async(req,res)=>{
  const status=clean(req.query.status);
  const result=await pool.query(`SELECT sub.id,sub.answer_text,sub.submitted_at,sub.score,sub.feedback,sub.graded_at,
    a.title AS assignment_title,a.max_score,a.due_at,c.id AS course_id,c.title AS course_title,
    u.id AS student_id,u.full_name AS student_name,u.email AS student_email,u.grade_level
    FROM submissions sub
    JOIN assignments a ON a.id=sub.assignment_id
    JOIN courses c ON c.id=a.course_id
    JOIN users u ON u.id=sub.student_id
    WHERE c.teacher_id=$1 AND ($2::text IS NULL OR ($2='pending' AND sub.graded_at IS NULL) OR ($2='graded' AND sub.graded_at IS NOT NULL))
    ORDER BY sub.submitted_at DESC LIMIT 300`,[req.auth.id,['pending','graded'].includes(status)?status:null]);
  res.json({submissions:result.rows});
}));
app.patch('/api/teacher/submissions/:submissionId/grade', requireDatabase, requireAuth, allow('teacher'), asyncRoute(async(req,res)=>{
  const score=Number(req.body.score), feedback=clean(req.body.feedback);
  if(!Number.isFinite(score) || score<0 || feedback.length>5000) return res.status(400).json({error:'أدخل علامة صحيحة وملاحظات لا تتجاوز 5000 حرف.'});
  const result=await pool.query(`UPDATE submissions sub SET score=$1,feedback=$2,graded_at=NOW()
    FROM assignments a,courses c
    WHERE sub.id=$3 AND sub.assignment_id=a.id AND a.course_id=c.id AND c.teacher_id=$4 AND $1<=a.max_score
    RETURNING sub.id,sub.score,sub.feedback,sub.graded_at,a.max_score`,[score,feedback||null,req.params.submissionId,req.auth.id]);
  if(!result.rowCount){
    const exists=await pool.query(`SELECT sub.id,a.max_score FROM submissions sub JOIN assignments a ON a.id=sub.assignment_id JOIN courses c ON c.id=a.course_id WHERE sub.id=$1 AND c.teacher_id=$2`,[req.params.submissionId,req.auth.id]);
    if(exists.rowCount) return res.status(400).json({error:'العلامة تتجاوز الدرجة القصوى للواجب ('+exists.rows[0].max_score+').' });
    return res.status(404).json({error:'الإجابة غير موجودة أو لا تملك صلاحية تصحيحها.'});
  }
  await pool.query('INSERT INTO audit_logs(actor_id,action,target_type,target_id,metadata) VALUES($1,$2,$3,$4,$5)',[req.auth.id,'submission_graded','submission',req.params.submissionId,JSON.stringify({score})]);
  res.json({submission:result.rows[0],message:'تم حفظ التصحيح وإرجاع العلامة للتلميذ.'});
}));

// Lesson schedule: a teacher owns the course; students only see published courses.
app.post('/api/teacher/courses/:courseId/sessions', requireDatabase, requireAuth, allow('teacher'), asyncRoute(async(req,res)=>{
  const title=clean(req.body.title), startsAt=clean(req.body.startsAt), endsAt=clean(req.body.endsAt)||null;
  const meetingUrl=clean(req.body.meetingUrl)||null;
  if(title.length<3 || !startsAt || Number.isNaN(Date.parse(startsAt)) || (endsAt && (Number.isNaN(Date.parse(endsAt)) || Date.parse(endsAt)<=Date.parse(startsAt)))) return res.status(400).json({error:'تحقق من عنوان الحصة وتاريخ البداية والنهاية.'});
  if(meetingUrl && !/^https:\/\//i.test(meetingUrl)) return res.status(400).json({error:'رابط الحصة يجب أن يبدأ بـ HTTPS.'});
  const result=await pool.query(`INSERT INTO class_sessions(course_id,title,starts_at,ends_at,meeting_url,status)
    SELECT id,$2,$3,$4,$5,'scheduled' FROM courses WHERE id=$1 AND teacher_id=$6 RETURNING *`,
    [req.params.courseId,title,startsAt,endsAt,meetingUrl,req.auth.id]);
  if(!result.rowCount) return res.status(404).json({error:'الدورة غير موجودة أو لا تملك صلاحية إدارتها.'});
  res.status(201).json({session:result.rows[0]});
}));
app.patch('/api/teacher/sessions/:sessionId/status', requireDatabase, requireAuth, allow('teacher'), asyncRoute(async(req,res)=>{
  const status=clean(req.body.status);
  if(!['scheduled','live','completed','cancelled'].includes(status)) return res.status(400).json({error:'حالة الحصة غير صالحة.'});
  const result=await pool.query(`UPDATE class_sessions cs SET status=$1 FROM courses c
    WHERE cs.id=$2 AND cs.course_id=c.id AND c.teacher_id=$3 RETURNING cs.id,cs.status`,[status,req.params.sessionId,req.auth.id]);
  if(!result.rowCount) return res.status(404).json({error:'الحصة غير موجودة أو لا تملك صلاحية إدارتها.'});
  res.json({session:result.rows[0]});
}));
app.get('/api/sessions', requireDatabase, requireAuth, currentUser, asyncRoute(async(req,res)=>{
  let sql,params;
  if(req.user.role==='teacher'){
    sql=`SELECT cs.id,cs.title,cs.starts_at,cs.ends_at,cs.meeting_url,cs.status,c.title AS course_title
      FROM class_sessions cs JOIN courses c ON c.id=cs.course_id WHERE c.teacher_id=$1 ORDER BY cs.starts_at LIMIT 100`;
    params=[req.user.id];
  } else if(req.user.role==='student'){
    sql=`SELECT cs.id,cs.title,cs.starts_at,cs.ends_at,cs.meeting_url,cs.status,c.title AS course_title
      FROM class_sessions cs JOIN courses c ON c.id=cs.course_id WHERE c.status='published' AND c.grade_level=$1 AND cs.status IN ('scheduled','live') AND (c.classroom_id IS NULL OR EXISTS (SELECT 1 FROM enrollments e WHERE e.classroom_id=c.classroom_id AND e.student_id=$2)) ORDER BY cs.starts_at LIMIT 100`;
    params=[req.user.grade_level||'',req.user.id];
  } else if(req.user.role==='admin'){
    sql=`SELECT cs.id,cs.title,cs.starts_at,cs.ends_at,cs.meeting_url,cs.status,c.title AS course_title
      FROM class_sessions cs JOIN courses c ON c.id=cs.course_id ORDER BY cs.starts_at LIMIT 200`;
    params=[];
  } else { return res.status(403).json({error:'هذه الصفحة غير متاحة لهذا الحساب.'}); }
  const result=await pool.query(sql,params);
  res.json({sessions:result.rows});
}));

app.get('/api/admin/overview', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const result=await pool.query(`SELECT
  COUNT(*) FILTER(WHERE role='student')::int AS students,
  COUNT(*) FILTER(WHERE role='teacher')::int AS teachers,
  COUNT(*) FILTER(WHERE role='teacher' AND status='pending')::int AS pending_teachers,
  COUNT(*) FILTER(WHERE role='parent')::int AS parents
  FROM users`);
  const courses=await pool.query("SELECT COUNT(*)::int AS total FROM courses");
  const classes=await pool.query("SELECT COUNT(*)::int AS total FROM classrooms WHERE status='active'");
  res.json({users:result.rows[0],courses:courses.rows[0].total,classrooms:classes.rows[0].total});
}));
app.get('/api/admin/users', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const role=['student','teacher','parent','admin'].includes(req.query.role)?req.query.role:null;
  const status=['pending','active','suspended','rejected'].includes(req.query.status)?req.query.status:null;
  const result=await pool.query('SELECT id,full_name,email,phone,role,status,grade_level,created_at FROM users WHERE ($1::text IS NULL OR role=$1) AND ($2::text IS NULL OR status=$2) ORDER BY created_at DESC LIMIT 200',[role,status]);
  res.json({users:result.rows});
}));
app.patch('/api/admin/users/:userId/status', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const status=clean(req.body.status);
  if(!['active','suspended','rejected'].includes(status)) return res.status(400).json({error:'حالة الحساب غير صالحة.'});
  const result=await pool.query("UPDATE users SET status=$1,updated_at=NOW(),session_version=session_version+1 WHERE id=$2 AND role<>'admin' RETURNING id,full_name,email,role,status",[status,req.params.userId]);
  if(!result.rowCount) return res.status(404).json({error:'المستخدم غير موجود.'});
  await pool.query('INSERT INTO audit_logs(actor_id,action,target_type,target_id,metadata) VALUES($1,$2,$3,$4,$5)',[req.auth.id,'user_status_changed','user',req.params.userId,JSON.stringify({status})]);
  res.json({user:result.rows[0]});
}));
app.get('/api/admin/classrooms', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const result=await pool.query(`SELECT c.id,c.name,c.grade_level,c.academic_year,c.capacity,c.status,c.created_at,
    COUNT(e.student_id)::int AS enrolled_count
    FROM classrooms c LEFT JOIN enrollments e ON e.classroom_id=c.id
    GROUP BY c.id ORDER BY c.created_at DESC LIMIT 200`);
  res.json({classrooms:result.rows});
}));
app.get('/api/admin/classrooms/:classroomId/students', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const result=await pool.query(`SELECT u.id,u.full_name,u.email,u.grade_level,e.enrolled_at
    FROM enrollments e JOIN users u ON u.id=e.student_id WHERE e.classroom_id=$1 ORDER BY u.full_name`,[req.params.classroomId]);
  res.json({students:result.rows});
}));
app.post('/api/admin/classrooms/:classroomId/enrollments', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const studentId=clean(req.body.studentId);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId)) return res.status(400).json({error:'معرّف التلميذ غير صالح.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const classroom=await client.query("SELECT id,grade_level,capacity,status FROM classrooms WHERE id=$1 FOR UPDATE",[req.params.classroomId]);
    if(!classroom.rowCount || classroom.rows[0].status!=='active'){await client.query('ROLLBACK');return res.status(404).json({error:'القسم غير موجود أو مؤرشف.'});}
    const student=await client.query("SELECT id,grade_level FROM users WHERE id=$1 AND role='student' AND status='active'",[studentId]);
    if(!student.rowCount || student.rows[0].grade_level!==classroom.rows[0].grade_level){await client.query('ROLLBACK');return res.status(400).json({error:'التلميذ غير نشط أو مستواه لا يطابق القسم.'});}
    const count=await client.query('SELECT COUNT(*)::int AS total FROM enrollments WHERE classroom_id=$1',[req.params.classroomId]);
    if(count.rows[0].total>=classroom.rows[0].capacity){await client.query('ROLLBACK');return res.status(409).json({error:'اكتملت سعة هذا القسم.'});}
    const added=await client.query('INSERT INTO enrollments(classroom_id,student_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING classroom_id,student_id',[req.params.classroomId,studentId]);
    if(!added.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'هذا التلميذ مسجل في القسم بالفعل.'});}
    await client.query("INSERT INTO audit_logs(actor_id,action,target_type,target_id,metadata) VALUES($1,'student_enrolled','classroom',$2,$3)",[req.auth.id,req.params.classroomId,JSON.stringify({studentId})]);
    await client.query('COMMIT');
    res.status(201).json({enrollment:added.rows[0],message:'تم تسجيل التلميذ في القسم.'});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));
app.delete('/api/admin/classrooms/:classroomId/enrollments/:studentId', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const result=await pool.query('DELETE FROM enrollments WHERE classroom_id=$1 AND student_id=$2 RETURNING student_id',[req.params.classroomId,req.params.studentId]);
  if(!result.rowCount)return res.status(404).json({error:'التسجيل غير موجود.'});
  res.json({ok:true,message:'تم إخراج التلميذ من القسم.'});
}));
app.post('/api/admin/classrooms', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const name=clean(req.body.name), grade=clean(req.body.gradeLevel), year=clean(req.body.academicYear)||String(new Date().getFullYear());
  const capacity=Number(req.body.capacity||30);
  if(name.length<2 || !VALID_GRADES.includes(grade) || !/^\d{4}-\d{4}$/.test(year) || !Number.isInteger(capacity) || capacity<1 || capacity>100) return res.status(400).json({error:'تحقق من اسم القسم والمستوى والسعة.'});
  const result=await pool.query('INSERT INTO classrooms(name,grade_level,academic_year,capacity) VALUES($1,$2,$3,$4) RETURNING *',[name,grade,year,capacity]);
  res.status(201).json({classroom:result.rows[0]});
}));
app.post('/api/admin/announcements', requireDatabase, requireAuth, allow('admin'), asyncRoute(async(req,res)=>{
  const title=clean(req.body.title), body=clean(req.body.body), audience=clean(req.body.audience||'all');
  if(title.length<3 || title.length>180 || body.length<3 || body.length>10000 || !['all','students','teachers','parents'].includes(audience)) return res.status(400).json({error:'تحقق من الإعلان والفئة المستهدفة.'});
  const result=await pool.query('INSERT INTO announcements(title,body,audience,created_by) VALUES($1,$2,$3,$4) RETURNING *',[title,body,audience,req.auth.id]);
  res.status(201).json({announcement:result.rows[0]});
}));
app.get('/api/announcements', requireDatabase, requireAuth, currentUser, asyncRoute(async(req,res)=>{
  const audience=req.user.role==='admin'?'all':req.user.role==='teacher'?'teachers':req.user.role==='student'?'students':'parents';
  const result=req.user.role==='admin'
    ? await pool.query("SELECT id,title,body,audience,created_at FROM announcements ORDER BY created_at DESC LIMIT 100")
    : await pool.query("SELECT id,title,body,audience,created_at FROM announcements WHERE audience='all' OR audience=$1 ORDER BY created_at DESC LIMIT 50",[audience]);
  res.json({announcements:result.rows});
}));

app.get('*', (req,res) => res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,req,res,next)=>{
  console.error('Request error:',err.message);
  if(res.headersSent) return next(err);
  const status=err.status||500;
  res.status(status).json({error: isProduction && status===500 ? 'حدث خطأ داخلي. حاول لاحقاً.' : err.message || 'حدث خطأ غير متوقع.'});
});
let server;
async function start(){
  if(isProduction && JWT_SECRET.length<32) throw new Error('JWT_SECRET must contain at least 32 characters in production.');
  if(isProduction && !pool) throw new Error('DATABASE_URL is required in production.');
  if(pool){
    const schemaSql=fs.readFileSync(path.join(__dirname,'database','schema.sql'),'utf8');
    await pool.query(schemaSql);
    console.log('ZEVORA SCHOOL database schema is ready.');
  }
  server=app.listen(PORT,()=>console.log(`ZEVORA SCHOOL listening on ${PORT}`));
}
async function shutdown(){
  if(server) server.close(async()=>{ if(pool) await pool.end(); process.exit(0); });
  else { if(pool) await pool.end(); process.exit(0); }
}
if(require.main===module){
  start().catch(error=>{ console.error('Startup failed:',error.message); process.exit(1); });
  process.on('SIGTERM',shutdown); process.on('SIGINT',shutdown);
}
module.exports = { app, validEmail, validPassword, validHttpsUrl, VALID_GRADES };

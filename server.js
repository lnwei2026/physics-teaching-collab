import express from 'express';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import { Store, id, now, verifyPassword, hashPassword } from './lib/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const sessions = new Map();
const clients = new Map();
const loginAttempts = new Map();
function tokenFor(userId) { const token = crypto.randomBytes(32).toString('hex'); sessions.set(token, { userId, expires: Date.now() + 1000 * 60 * 60 * 24 * 14 }); return token; }
function auth(store) { return (req, res, next) => {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, ''); const session = token && sessions.get(token);
  if (!session || session.expires < Date.now()) return res.status(401).json({ error: '登录已失效，请重新登录' });
  req.user = store.db.users.find(u => u.id === session.userId); if (!req.user) return res.status(401).json({ error: '账号不存在' }); next();
}; }
const clean = (value, max = 500) => String(value ?? '').trim().slice(0, max);
const broadcast = (type, payload) => { const message = JSON.stringify({ type, payload }); for (const [socket, info] of clients) if (socket.readyState === WebSocket.OPEN && info.userId) socket.send(message); };

export async function createApp(options = {}) {
  const dataDir = options.dataDir || process.env.DATA_DIR || path.join(ROOT, 'data');
  const store = new Store(dataDir); await store.init();
  const app = express(); app.disable('x-powered-by'); app.use(express.json({ limit: '2mb' }));
  app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Referrer-Policy', 'same-origin'); next(); });
  const upload = multer({ storage: multer.diskStorage({ destination: store.uploadDir, filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname).slice(0, 12)}`) }), limits: { fileSize: 30 * 1024 * 1024, files: 1 } });

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: now() }));
  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip || 'local'; const attempt = loginAttempts.get(ip) || { count: 0, since: Date.now() };
    if (Date.now() - attempt.since > 60000) { attempt.count = 0; attempt.since = Date.now(); }
    if (attempt.count >= 10) return res.status(429).json({ error: '尝试次数过多，请一分钟后再试' });
    const { username, password } = req.body || {}; const user = store.db.users.find(u => u.username === clean(username, 40));
    if (!user || !verifyPassword(String(password || ''), user.password)) { loginAttempts.set(ip, { count: attempt.count + 1, since: attempt.since }); return res.status(401).json({ error: '用户名或密码不正确' }); }
    loginAttempts.delete(ip); res.json({ token: tokenFor(user.id), user: store.publicUser(user) });
  });
  app.post('/api/auth/register', async (req, res) => {
    const username = clean(req.body?.username, 30), name = clean(req.body?.name, 30), password = String(req.body?.password || '');
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) return res.status(400).json({ error: '用户名需为 3–30 位字母、数字或下划线' });
    if (!name || password.length < 8) return res.status(400).json({ error: '请填写姓名，密码至少 8 位' });
    if (req.body?.inviteCode !== (process.env.INVITE_CODE || 'PHYSICS_TEAM')) return res.status(403).json({ error: '教研组邀请码不正确' });
    if (store.db.users.some(u => u.username === username)) return res.status(409).json({ error: '该用户名已存在' });
    const user = { id: id(), username, name, role: 'teacher', subject: clean(req.body?.subject, 30) || '高中物理', password: hashPassword(password), createdAt: now() };
    await store.mutate(db => db.users.push(user)); res.status(201).json({ token: tokenFor(user.id), user: store.publicUser(user) });
  });

  app.use('/api', auth(store));
  app.get('/api/me', (req, res) => res.json({ user: store.publicUser(req.user) }));
  app.get('/api/bootstrap', (_req, res) => res.json({ users: store.db.users.map(u => store.publicUser(u)), lessons: store.db.lessons.map(l => store.lessonSummary(l)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), tasks: store.db.tasks, materials: store.db.materials }));
  app.get('/api/lessons/:id', (req, res) => { const lesson = store.db.lessons.find(l => l.id === req.params.id); if (!lesson) return res.status(404).json({ error: '教案不存在' }); res.json({ lesson }); });
  app.post('/api/lessons', async (req, res) => {
    const title = clean(req.body?.title, 100); if (!title) return res.status(400).json({ error: '请输入课题名称' });
    const lesson = { id: id(), title, grade: clean(req.body?.grade, 20) || '高二', chapter: clean(req.body?.chapter, 100) || '未分类', subject: clean(req.body?.subject, 50) || '', ownerId: req.user.id, ownerName: req.user.name, status: '草稿', tags: [], objectives: '', content: `# ${title}\n\n## 一、学情分析\n\n\n## 二、教学目标\n\n\n## 三、教学重点与难点\n\n\n## 四、教学过程\n\n\n## 五、作业与评价\n`, versions: [], comments: [], editors: [req.user.id], createdAt: now(), updatedAt: now() };
    await store.mutate(db => db.lessons.unshift(lesson)); broadcast('lesson:created', store.lessonSummary(lesson)); res.status(201).json({ lesson });
  });
  app.put('/api/lessons/:id', async (req, res) => {
    const lesson = store.db.lessons.find(l => l.id === req.params.id); if (!lesson) return res.status(404).json({ error: '教案不存在' });
    const before = JSON.stringify({ title: lesson.title, objectives: lesson.objectives, content: lesson.content, status: lesson.status });
    const version = { id: id(), savedBy: req.user.name, savedAt: now(), title: lesson.title, objectives: lesson.objectives, content: lesson.content, status: lesson.status };
    for (const key of ['title', 'chapter', 'subject', 'grade', 'objectives', 'content', 'status']) if (typeof req.body?.[key] === 'string') lesson[key] = clean(req.body[key], key === 'content' || key === 'objectives' ? 300000 : 300);
    if (Array.isArray(req.body?.tags)) lesson.tags = req.body.tags.slice(0, 10).map(t => clean(t, 20)).filter(Boolean);
    const after = JSON.stringify({ title: lesson.title, objectives: lesson.objectives, content: lesson.content, status: lesson.status });
    if (before !== after) { lesson.versions.unshift(version); lesson.versions = lesson.versions.slice(0, 40); if (!lesson.editors.includes(req.user.id)) lesson.editors.push(req.user.id); lesson.updatedAt = now(); await store.write(store.db); }
    const summary = store.lessonSummary(lesson); broadcast('lesson:updated', { summary, lessonId: lesson.id, editorId: req.user.id, editorName: req.user.name, content: lesson.content, objectives: lesson.objectives, updatedAt: lesson.updatedAt }); res.json({ lesson, summary });
  });
  app.post('/api/lessons/:id/versions/:versionId/restore', async (req, res) => {
    const lesson = store.db.lessons.find(l => l.id === req.params.id); const version = lesson?.versions.find(v => v.id === req.params.versionId); if (!lesson || !version) return res.status(404).json({ error: '版本不存在' });
    lesson.versions.unshift({ id: id(), savedBy: req.user.name, savedAt: now(), title: lesson.title, objectives: lesson.objectives, content: lesson.content, status: lesson.status }); Object.assign(lesson, { title: version.title, objectives: version.objectives, content: version.content, status: version.status, updatedAt: now() }); await store.write(store.db);
    broadcast('lesson:updated', { summary: store.lessonSummary(lesson), lessonId: lesson.id, editorId: req.user.id, editorName: req.user.name, content: lesson.content, objectives: lesson.objectives, updatedAt: lesson.updatedAt }); res.json({ lesson });
  });
  app.post('/api/lessons/:id/comments', async (req, res) => {
    const lesson = store.db.lessons.find(l => l.id === req.params.id), text = clean(req.body?.text, 2000);
    if (!lesson) return res.status(404).json({ error: '教案不存在' }); if (!text) return res.status(400).json({ error: '评论不能为空' });
    const comment = { id: id(), userId: req.user.id, userName: req.user.name, text, createdAt: now() }; lesson.comments.push(comment); await store.write(store.db); broadcast('comment:created', { lessonId: lesson.id, comment }); res.status(201).json({ comment });
  });

  app.post('/api/tasks', async (req, res) => {
    const title = clean(req.body?.title, 120); if (!title) return res.status(400).json({ error: '请输入任务名称' });
    const assignee = store.db.users.find(u => u.id === req.body?.assigneeId) || req.user;
    const task = { id: id(), title, lessonId: req.body?.lessonId || null, assigneeId: assignee.id, assigneeName: assignee.name, creatorId: req.user.id, dueDate: clean(req.body?.dueDate, 10), priority: ['高', '中', '低'].includes(req.body?.priority) ? req.body.priority : '中', status: ['待开始', '进行中', '已完成'].includes(req.body?.status) ? req.body.status : '待开始', notes: clean(req.body?.notes, 2000), createdAt: now(), updatedAt: now() };
    await store.mutate(db => db.tasks.unshift(task)); broadcast('task:changed', task); res.status(201).json({ task });
  });
  app.put('/api/tasks/:id', async (req, res) => {
    const task = store.db.tasks.find(t => t.id === req.params.id); if (!task) return res.status(404).json({ error: '任务不存在' }); const assignee = store.db.users.find(u => u.id === req.body?.assigneeId);
    for (const key of ['title', 'notes', 'dueDate']) if (typeof req.body?.[key] === 'string') task[key] = clean(req.body[key], key === 'notes' ? 2000 : 120);
    if (['高', '中', '低'].includes(req.body?.priority)) task.priority = req.body.priority; if (['待开始', '进行中', '已完成'].includes(req.body?.status)) task.status = req.body.status;
    if (assignee) { task.assigneeId = assignee.id; task.assigneeName = assignee.name; } task.updatedAt = now(); await store.write(store.db); broadcast('task:changed', task); res.json({ task });
  });
  app.delete('/api/tasks/:id', async (req, res) => { const index = store.db.tasks.findIndex(t => t.id === req.params.id); if (index < 0) return res.status(404).json({ error: '任务不存在' }); const [task] = store.db.tasks.splice(index, 1); await store.write(store.db); broadcast('task:deleted', { id: task.id }); res.json({ ok: true }); });

  app.get('/api/materials/:id/download', async (req, res) => { const material = store.db.materials.find(m => m.id === req.params.id); if (!material) return res.status(404).json({ error: '资料不存在' }); material.downloads = (material.downloads || 0) + 1; await store.write(store.db); res.download(path.join(store.uploadDir, material.storedName), material.originalName); });
  app.post('/api/materials', upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: '请选择文件' }); const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const material = { id: id(), originalName, storedName: req.file.filename, size: req.file.size, mime: req.file.mimetype, grade: clean(req.body?.grade, 20) || '通用', chapter: clean(req.body?.chapter, 100) || '未分类', type: clean(req.body?.type, 20) || '其他', description: clean(req.body?.description, 500), uploaderId: req.user.id, uploaderName: req.user.name, downloads: 0, createdAt: now() };
    store.db.materials.unshift(material); await store.write(store.db); broadcast('material:created', material); res.status(201).json({ material });
  });
  app.delete('/api/materials/:id', async (req, res) => {
    const index = store.db.materials.findIndex(m => m.id === req.params.id); if (index < 0) return res.status(404).json({ error: '资料不存在' }); const material = store.db.materials[index];
    if (material.uploaderId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: '只能删除自己上传的资料' }); store.db.materials.splice(index, 1); await store.write(store.db); await fs.unlink(path.join(store.uploadDir, material.storedName)).catch(() => {}); broadcast('material:deleted', { id: material.id }); res.json({ ok: true });
  });

  app.use('/vendor/katex', express.static(path.join(ROOT, 'node_modules/katex')));
  app.get('/vendor/marked.js', (_req, res) => res.sendFile(path.join(ROOT, 'node_modules/marked/lib/marked.umd.js')));
  app.get('/vendor/purify.js', (_req, res) => res.sendFile(path.join(ROOT, 'node_modules/dompurify/dist/purify.js')));
  app.use(express.static(path.join(ROOT, 'public'))); app.get('/{*path}', (_req, res) => res.sendFile(path.join(ROOT, 'public/index.html')));
  app.use((err, _req, res, _next) => { if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? '文件不能超过 30MB' : '文件上传失败' }); console.error(err); res.status(500).json({ error: '服务器处理失败，请稍后重试' }); });

  const server = http.createServer(app), wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://localhost'), session = sessions.get(url.searchParams.get('token'));
    if (url.pathname !== '/ws' || !session || session.expires < Date.now()) return socket.destroy();
    wss.handleUpgrade(request, socket, head, ws => {
      clients.set(ws, { userId: session.userId, lessonId: null });
      ws.on('message', raw => { try {
        const msg = JSON.parse(raw.toString()), info = clients.get(ws); if (msg.type === 'lesson:join') info.lessonId = clean(msg.lessonId, 50); if (msg.type === 'lesson:leave') info.lessonId = null;
        if (msg.type === 'typing' && info.lessonId) { const user = store.db.users.find(u => u.id === info.userId), data = JSON.stringify({ type: 'typing', payload: { lessonId: info.lessonId, userId: info.userId, name: user?.name } }); for (const [peer, peerInfo] of clients) if (peer !== ws && peer.readyState === WebSocket.OPEN && peerInfo.lessonId === info.lessonId) peer.send(data); }
      } catch { /* ignore malformed client messages */ } });
      ws.on('close', () => clients.delete(ws));
    });
  });
  return { app, server, store, wss };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000), { server } = await createApp();
  server.listen(port, '0.0.0.0', () => { console.log(`\n物理集备室已启动：http://localhost:${port}`); console.log(`局域网访问：http://<本机IP>:${port}`); console.log(`初始管理员：admin / ${process.env.ADMIN_PASSWORD || 'Physics@2026'}\n`); });
}

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';

let server, wss, base, token, dir;
before(async () => {
  process.env.ADMIN_PASSWORD = 'TestPassword2026';
  dir = await mkdtemp(path.join(tmpdir(), 'physics-collab-'));
  ({ server, wss } = await createApp({ dataDir: dir }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'TestPassword2026' }) });
  const data = await response.json(); token = data.token;
});
after(async () => { wss.close(); await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); });
async function request(route, options = {}) {
  const response = await fetch(`${base}/api${route}`, { ...options, headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }, body: options.body ? JSON.stringify(options.body) : undefined });
  const data = await response.json(); return { response, data };
}
test('管理员登录与数据概览', async () => {
  assert.ok(token); const { response, data } = await request('/bootstrap');
  assert.equal(response.status, 200); assert.equal(data.users[0].username, 'admin'); assert.equal(data.users[0].password, undefined); assert.equal(data.lessons.length, 1);
});
test('教师可通过邀请码注册', async () => {
  const { response, data } = await request('/auth/register', { method: 'POST', body: { username: 'teacher_wang', name: '王老师', password: 'Password123', inviteCode: 'PHYSICS_TEAM' } });
  assert.equal(response.status, 201); assert.equal(data.user.name, '王老师'); assert.equal(data.user.role, 'teacher');
});
test('教案创建、修改、评论和版本恢复', async () => {
  const created = await request('/lessons', { method: 'POST', body: { title: '牛顿第二定律', grade: '高一', chapter: '必修第一册 · 第四章' } });
  assert.equal(created.response.status, 201); const lessonId = created.data.lesson.id;
  const updated = await request(`/lessons/${lessonId}`, { method: 'PUT', body: { content: '# 牛顿第二定律\n\n物体的加速度与合外力成正比。', objectives: '理解并应用定律', status: '集备中' } });
  assert.equal(updated.data.lesson.versions.length, 1); assert.equal(updated.data.lesson.status, '集备中');
  const comment = await request(`/lessons/${lessonId}/comments`, { method: 'POST', body: { text: '建议补充实验误差的讨论。' } }); assert.equal(comment.response.status, 201);
  const versionId = updated.data.lesson.versions[0].id;
  const restored = await request(`/lessons/${lessonId}/versions/${versionId}/restore`, { method: 'POST' });
  assert.equal(restored.response.status, 200); assert.match(restored.data.lesson.content, /牛顿第二定律/); assert.ok(restored.data.lesson.versions.length >= 2);
});
test('任务创建与状态推进', async () => {
  const created = await request('/tasks', { method: 'POST', body: { title: '整理单元测试', priority: '高', dueDate: '2026-12-30' } }); assert.equal(created.response.status, 201);
  const updated = await request(`/tasks/${created.data.task.id}`, { method: 'PUT', body: { status: '已完成' } }); assert.equal(updated.data.task.status, '已完成');
});
test('资料上传与持久化记录', async () => {
  const form = new FormData(); form.append('file', new Blob(['实验数据测试'], { type: 'text/plain' }), '实验记录.txt'); form.append('chapter', '必修第一册 · 实验'); form.append('type', '实验');
  const response = await fetch(`${base}/api/materials`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form }); const data = await response.json();
  assert.equal(response.status, 201); assert.equal(data.material.originalName, '实验记录.txt'); assert.equal(data.material.size, 18);
});
test('未登录请求被拒绝', async () => { const response = await fetch(`${base}/api/bootstrap`); assert.equal(response.status, 401); });

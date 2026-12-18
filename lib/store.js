import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, key] = stored.split(':');
  const candidate = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(candidate, Buffer.from(key, 'hex'));
}

export class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'db.json');
    this.uploadDir = path.join(dataDir, 'uploads');
    this.queue = Promise.resolve();
  }
  async init() {
    await fs.mkdir(this.uploadDir, { recursive: true });
    try { await fs.access(this.file); } catch { await this.write(this.seed()); }
    this.db = JSON.parse(await fs.readFile(this.file, 'utf8'));
  }
  seed() {
    const createdAt = now();
    const adminId = id();
    const lessonId = id();
    const taskId = id();
    return {
      users: [{ id: adminId, username: 'admin', name: '教研组长', role: 'admin', subject: '高中物理', password: hashPassword(process.env.ADMIN_PASSWORD || 'Physics@2026'), createdAt }],
      lessons: [{
        id: lessonId, title: '楞次定律', grade: '高二', chapter: '选择性必修第二册 · 第二章', subject: '电磁感应',
        ownerId: adminId, ownerName: '教研组长', status: '集备中', tags: ['电磁感应', '实验探究'],
        objectives: '1. 理解楞次定律的内容，知道感应电流方向与磁通量变化的关系。\n2. 经历实验探究过程，能运用“增反减同”判断感应电流方向。\n3. 在分析与论证中发展科学思维。',
        content: '# 楞次定律\n\n## 一、学情分析\n学生已经掌握磁通量及感应电流产生的条件，但对“阻碍变化”的理解容易停留在机械记忆层面。\n\n## 二、教学重点与难点\n- **重点：** 楞次定律的理解与应用。\n- **难点：** 从能量转化角度理解“阻碍”的物理意义。\n\n## 三、教学过程\n### 1. 情境引入（5 分钟）\n演示条形磁铁插入和拔出线圈时灵敏电流计指针偏转。\n\n### 2. 实验探究（15 分钟）\n记录 N 极、S 极分别插入和拔出时的磁通量变化、感应电流方向及感应磁场方向。\n\n### 3. 规律建构（12 分钟）\n引导学生概括：感应电流具有这样的方向，即感应电流的磁场总要**阻碍引起感应电流的磁通量的变化**。\n\n### 4. 巩固应用（10 分钟）\n按“原磁场方向—磁通量变化—感应磁场方向—感应电流方向”四步分析典型问题。\n\n## 四、作业设计\n分层布置教材练习与一道生活情境题。',
        versions: [], comments: [], editors: [adminId], createdAt, updatedAt: createdAt
      }],
      tasks: [
        { id: taskId, title: '完善楞次定律探究实验记录表', lessonId, assigneeId: adminId, assigneeName: '教研组长', creatorId: adminId, dueDate: '2026-12-22', priority: '高', status: '进行中', notes: '补充实验误差分析与评价量规。', createdAt, updatedAt: createdAt },
        { id: id(), title: '整理电磁感应单元分层作业', lessonId: null, assigneeId: adminId, assigneeName: '教研组长', creatorId: adminId, dueDate: '2026-12-25', priority: '中', status: '待开始', notes: '基础题、提升题和拓展题按 5:3:2 配置。', createdAt, updatedAt: createdAt },
        { id: id(), title: '上传本周集备纪要', lessonId: null, assigneeId: adminId, assigneeName: '教研组长', creatorId: adminId, dueDate: '2026-12-18', priority: '中', status: '已完成', notes: '', createdAt, updatedAt: createdAt }
      ],
      materials: []
    };
  }
  async write(data) {
    const temp = `${this.file}.tmp`;
    await fs.writeFile(temp, JSON.stringify(data, null, 2));
    await fs.rename(temp, this.file);
  }
  async mutate(fn) {
    const operation = this.queue.then(async () => { const result = fn(this.db); await this.write(this.db); return result; });
    this.queue = operation.catch(() => {});
    return operation;
  }
  publicUser(user) { if (!user) return null; const { password, ...safe } = user; return safe; }
  lessonSummary(lesson) { const { versions, comments, ...summary } = lesson; return { ...summary, commentCount: comments.length, versionCount: versions.length }; }
}
export { id, now };

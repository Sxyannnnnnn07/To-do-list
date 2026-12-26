const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const auth = require('../middleware/auth');
const User = require('../models/User');
const Task = require('../models/Task');

// All Classroom routes require JWT auth
router.use(auth);

/**
 * AES-256-GCM helpers for encrypting stored Google refresh tokens
 */
function getEncryptionKey() {
  const secret = process.env.JWT_SECRET || 'fallback-classroom-secret';
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptToken(plainText) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptToken(cipherText) {
  if (!cipherText || typeof cipherText !== 'string') return null;
  const parts = cipherText.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final()
  ]);
  return decrypted.toString('utf8');
}

function isAutoSyncServerConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

/**
 * Owner-only access check via CLASSROOM_ALLOWED_USERS env var (comma-separated emails or usernames).
 * Fail-closed: if env var is not configured, returns false so no unauthorized user can access it.
 */
async function isAllowedClassroomOwner(userId) {
  const rawAllowed = process.env.CLASSROOM_ALLOWED_USERS || '';
  const allowedList = rawAllowed
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  if (allowedList.length === 0) return { allowed: false, reason: 'not_configured' };

  const user = await User.findById(userId).select('username email').lean();
  if (!user) return { allowed: false, reason: 'user_not_found' };

  const userEmail = (user.email || '').trim().toLowerCase();
  const userName = (user.username || '').trim().toLowerCase();

  const isMatch = allowedList.includes(userEmail) || allowedList.includes(userName);
  return { allowed: isMatch, reason: isMatch ? 'ok' : 'forbidden' };
}

/**
 * Mint a fresh Google Classroom access token using the user's encrypted refresh token
 */
async function getFreshClassroomAccessToken(userId) {
  if (!isAutoSyncServerConfigured()) {
    const error = new Error('ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_SECRET บนเซิร์ฟเวอร์');
    error.status = 400;
    error.code = 'missing_client_secret';
    throw error;
  }

  const user = await User.findById(userId).select('+classroomRefreshToken');
  if (!user || !user.classroomRefreshToken) {
    const error = new Error('ยังไม่ได้เชื่อมต่อ Google Classroom Auto-Sync');
    error.status = 401;
    error.needsReconnect = true;
    throw error;
  }

  let refreshToken = null;
  try {
    refreshToken = decryptToken(user.classroomRefreshToken);
  } catch {
    refreshToken = null;
  }

  if (!refreshToken) {
    user.classroomRefreshToken = null;
    await user.save();
    const error = new Error('โทเค็น Google Classroom เสียหายหรือหมดอายุ กรุณาเชื่อมต่อใหม่');
    error.status = 401;
    error.needsReconnect = true;
    throw error;
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      grant_type: 'refresh_token'
    })
  });

  const data = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !data.access_token) {
    if (data.error === 'invalid_grant' || tokenRes.status === 400 || tokenRes.status === 401) {
      user.classroomRefreshToken = null;
      await user.save();
      const error = new Error('สิทธิ์ Google Classroom หมดอายุ กรุณากดเชื่อมต่อใหม่');
      error.status = 401;
      error.needsReconnect = true;
      throw error;
    }
    const error = new Error(data.error_description || data.error || 'ไม่สามารถต่ออายุโทเค็น Google ได้');
    error.status = 502;
    throw error;
  }

  return data.access_token;
}

/**
 * Helper: call Google Classroom API (Read-Only)
 */
async function fetchClassroomJSON(url, accessToken) {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg = errBody.error?.message || `Google Classroom API error (${res.status})`;
    const error = new Error(msg);
    error.status = res.status;
    throw error;
  }

  return res.json();
}

/**
 * Fetch and normalize active courses list
 */
async function fetchActiveCourses(accessToken) {
  const coursesData = await fetchClassroomJSON(
    'https://classroom.googleapis.com/v1/courses?courseStates=ACTIVE&pageSize=100',
    accessToken
  );

  return (coursesData.courses || [])
    .map(c => ({
      id: c.id,
      name: (c.name || 'ไม่มีชื่อวิชา').trim(),
      section: (c.section || '').trim()
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'th'));
}

/**
 * Convert Google Classroom UTC dueDate + dueTime into Asia/Bangkok (UTC+7) YYYY-MM-DD and HH:mm
 */
function convertGoogleDueToBangkok(dueDateObj, dueTimeObj) {
  if (!dueDateObj || !dueDateObj.year || !dueDateObj.month || !dueDateObj.day) {
    return { dueDate: '', dueTime: '' };
  }

  const year = dueDateObj.year;
  const month = dueDateObj.month - 1;
  const day = dueDateObj.day;
  const hours = dueTimeObj && typeof dueTimeObj.hours === 'number' ? dueTimeObj.hours : 23;
  const minutes = dueTimeObj && typeof dueTimeObj.minutes === 'number' ? dueTimeObj.minutes : 59;

  let bkkDate;
  if (dueTimeObj && (typeof dueTimeObj.hours === 'number' || typeof dueTimeObj.minutes === 'number')) {
    const utcMs = Date.UTC(year, month, day, hours, minutes);
    bkkDate = new Date(utcMs + 7 * 60 * 60 * 1000);
  } else {
    bkkDate = new Date(Date.UTC(year, month, day, 23, 59));
  }

  const yyyy = bkkDate.getUTCFullYear();
  const mm = String(bkkDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bkkDate.getUTCDate()).padStart(2, '0');
  const hh = String(bkkDate.getUTCHours()).padStart(2, '0');
  const min = String(bkkDate.getUTCMinutes()).padStart(2, '0');

  return {
    dueDate: `${yyyy}-${mm}-${dd}`,
    dueTime: `${hh}:${min}`
  };
}

/**
 * Auto-compute priority based on due date urgency
 */
function computeAutoPriority(dueDate, dueTime, isCompleted) {
  if (!dueDate || isCompleted) return 'low';
  const target = new Date(`${dueDate}T${dueTime || '23:59'}:00+07:00`);
  const diffDays = (target.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
  if (diffDays <= 2) return 'high';
  if (diffDays <= 7) return 'medium';
  return 'low';
}

/**
 * Core batched sync engine shared by manual sync & auto-sync (eliminates N+1 queries via bulkWrite)
 */
async function syncCoursesForUser(userId, accessToken, courses) {
  if (!Array.isArray(courses) || courses.length === 0) {
    return { added: 0, updated: 0, skipped: 0, coursesCount: 0 };
  }

  const courseResults = await Promise.allSettled(
    courses.map(async (course) => {
      const [workRes, subRes] = await Promise.all([
        fetchClassroomJSON(
          `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(course.id)}/courseWork?courseWorkStates=PUBLISHED&pageSize=50`,
          accessToken
        ),
        fetchClassroomJSON(
          `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(course.id)}/courseWork/-/studentSubmissions?userId=me&pageSize=100`,
          accessToken
        )
      ]);
      return {
        course,
        courseWork: workRes.courseWork || [],
        submissions: subRes.studentSubmissions || []
      };
    })
  );

  let added = 0;
  let updated = 0;
  let skipped = 0;

  const preparedItems = [];
  for (const result of courseResults) {
    if (result.status !== 'fulfilled') continue;
    const { course, courseWork, submissions } = result.value;

    const submissionMap = new Map();
    for (const sub of submissions) {
      if (sub.courseWorkId) {
        submissionMap.set(sub.courseWorkId, sub);
      }
    }

    for (const work of courseWork) {
      if (!work.id || !work.title) {
        skipped++;
        continue;
      }

      const classroomWorkId = `${course.id}_${work.id}`;
      const submission = submissionMap.get(work.id);
      const isTurnedIn = Boolean(submission && (submission.state === 'TURNED_IN' || submission.state === 'RETURNED'));
      const { dueDate, dueTime } = convertGoogleDueToBangkok(work.dueDate, work.dueTime);
      const priority = computeAutoPriority(dueDate, dueTime, isTurnedIn);

      preparedItems.push({
        classroomWorkId,
        subjectName: (course.name || 'Google Classroom').trim().slice(0, 80),
        title: work.title.trim().slice(0, 140),
        cleanDetail: (work.description || '').trim().slice(0, 350),
        dueDate,
        dueTime,
        priority,
        isTurnedIn,
        alternateLink: work.alternateLink || null
      });
    }
  }

  if (preparedItems.length > 0) {
    const workIds = preparedItems.map(item => item.classroomWorkId);
    const existingTasks = await Task.find({
      userId,
      classroomWorkId: { $in: workIds }
    }).lean();

    const existingMap = new Map();
    for (const t of existingTasks) {
      existingMap.set(t.classroomWorkId, t);
    }

    const bulkOps = [];
    const now = Date.now();

    for (const item of preparedItems) {
      const existing = existingMap.get(item.classroomWorkId);
      if (!existing) {
        bulkOps.push({
          insertOne: {
            document: {
              userId,
              subject: item.subjectName,
              title: item.title,
              detail: item.cleanDetail,
              dueDate: item.dueDate,
              dueTime: item.dueTime,
              priority: item.priority,
              status: item.isTurnedIn ? 'completed' : 'pending',
              completedAt: item.isTurnedIn ? now : null,
              source: 'classroom',
              classroomWorkId: item.classroomWorkId,
              classroomUrl: item.alternateLink,
              createdAt: now
            }
          }
        });
        added++;
      } else {
        const updateFields = {};
        if (existing.title !== item.title) updateFields.title = item.title;
        if (existing.dueDate !== item.dueDate || existing.dueTime !== item.dueTime) {
          updateFields.dueDate = item.dueDate;
          updateFields.dueTime = item.dueTime;
        }
        if (item.alternateLink && existing.classroomUrl !== item.alternateLink) {
          updateFields.classroomUrl = item.alternateLink;
        }
        if (item.isTurnedIn && existing.status !== 'completed') {
          updateFields.status = 'completed';
          updateFields.completedAt = now;
        }
        if (Object.keys(updateFields).length > 0) {
          bulkOps.push({
            updateOne: {
              filter: { _id: existing._id },
              update: { $set: updateFields }
            }
          });
          updated++;
        } else {
          skipped++;
        }
      }
    }

    if (bulkOps.length > 0) {
      await Task.bulkWrite(bulkOps, { ordered: false });
    }
  }

  return {
    added,
    updated,
    skipped,
    coursesCount: courses.length
  };
}

// GET /api/classroom/status — access check + auto-sync connection & settings
router.get('/status', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    if (!check.allowed) {
      return res.json(check);
    }

    const user = await User.findById(req.user.id)
      .select('+classroomRefreshToken classroomAutoSync classroomStarredCourses classroomLastSyncedAt')
      .lean();

    res.json({
      ...check,
      autoSyncSupported: isAutoSyncServerConfigured(),
      connected: Boolean(user && user.classroomRefreshToken),
      autoSync: Boolean(user && user.classroomAutoSync),
      starredCourses: (user && Array.isArray(user.classroomStarredCourses)) ? user.classroomStarredCourses : [],
      lastSyncedAt: user ? user.classroomLastSyncedAt : null
    });
  } catch (error) {
    console.error('Classroom status error:', error);
    res.status(500).json({ allowed: false, message: 'Server error' });
  }
});

// POST /api/classroom/connect — exchange Google GIS popup authorization code for encrypted refresh token
router.post('/connect', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    if (!check.allowed) {
      return res.status(403).json({ message: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานฟีเจอร์ซิงค์ Google Classroom' });
    }

    if (!isAutoSyncServerConfigured()) {
      return res.status(400).json({
        code: 'missing_client_secret',
        message: 'ยังไม่ได้ตั้งค่า GOOGLE_CLIENT_SECRET บนเซิร์ฟเวอร์ (Vercel / .env)'
      });
    }

    const { code } = req.body;
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ message: 'Missing Google authorization code' });
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: 'postmessage',
        grant_type: 'authorization_code'
      })
    });

    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.status(400).json({
        message: tokenData.error_description || tokenData.error || 'ไม่สามารถเชื่อมต่อ Google Classroom ได้'
      });
    }

    const user = await User.findById(req.user.id).select('+classroomRefreshToken');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (tokenData.refresh_token) {
      user.classroomRefreshToken = encryptToken(tokenData.refresh_token);
    }

    if (!user.classroomRefreshToken) {
      return res.status(400).json({
        message: 'Google ไม่ได้ส่ง Refresh Token กลับมา กรุณาลองกดเชื่อมต่ออีกครั้งและกดอนุญาตสิทธิ์'
      });
    }

    user.classroomAutoSync = true;
    await user.save();

    let courses = [];
    try {
      courses = await fetchActiveCourses(tokenData.access_token);
    } catch (courseErr) {
      console.error('Fetch courses after connect failed:', courseErr.message);
    }

    res.json({
      connected: true,
      autoSync: user.classroomAutoSync,
      starredCourses: user.classroomStarredCourses || [],
      lastSyncedAt: user.classroomLastSyncedAt || null,
      courses
    });
  } catch (error) {
    console.error('Classroom connect error:', error);
    res.status(500).json({ message: error.message || 'ไม่สามารถเชื่อมต่อ Google Classroom ได้' });
  }
});

// PUT /api/classroom/settings — save autoSync toggle & starred courses to DB (synced across devices)
router.put('/settings', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    if (!check.allowed) {
      return res.status(403).json({ message: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานฟีเจอร์ซิงค์ Google Classroom' });
    }

    const updates = {};
    if (typeof req.body.autoSync === 'boolean') {
      updates.classroomAutoSync = req.body.autoSync;
    }
    if (Array.isArray(req.body.starredCourses)) {
      updates.classroomStarredCourses = req.body.starredCourses
        .filter(c => c && typeof c.id === 'string' && c.id.trim())
        .slice(0, 60)
        .map(c => ({
          id: c.id.trim(),
          name: (c.name || 'ไม่มีชื่อวิชา').trim().slice(0, 120),
          section: (c.section || '').trim().slice(0, 80)
        }));
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $set: updates },
      { new: true }
    )
      .select('classroomAutoSync classroomStarredCourses classroomLastSyncedAt')
      .lean();

    res.json({
      autoSync: Boolean(user?.classroomAutoSync),
      starredCourses: user?.classroomStarredCourses || [],
      lastSyncedAt: user?.classroomLastSyncedAt || null
    });
  } catch (error) {
    console.error('Classroom settings error:', error);
    res.status(500).json({ message: 'ไม่สามารถบันทึกการตั้งค่า Classroom ได้' });
  }
});

// POST /api/classroom/courses — fetch active courses using provided accessToken OR stored refresh token
router.post('/courses', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    if (!check.allowed) {
      return res.status(403).json({ message: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานฟีเจอร์ซิงค์ Google Classroom' });
    }

    let accessToken = req.body && typeof req.body.accessToken === 'string' ? req.body.accessToken : '';
    if (!accessToken) {
      accessToken = await getFreshClassroomAccessToken(req.user.id);
    }

    const courses = await fetchActiveCourses(accessToken);
    res.json({ courses });
  } catch (error) {
    console.error('Classroom courses error:', error);
    const status = error.status === 400 || error.status === 401 || error.status === 403 ? error.status : 500;
    res.status(status).json({
      needsReconnect: Boolean(error.needsReconnect),
      code: error.code,
      message: error.message || 'ไม่สามารถดึงรายชื่อวิชาจาก Google Classroom ได้'
    });
  }
});

// POST /api/classroom/auto-sync — silent background sync for all starred courses using stored refresh token
router.post('/auto-sync', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    if (!check.allowed) {
      return res.status(403).json({ message: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานฟีเจอร์ซิงค์ Google Classroom' });
    }

    const user = await User.findById(req.user.id)
      .select('classroomStarredCourses classroomLastSyncedAt')
      .lean();

    const coursesToSync = (Array.isArray(req.body?.courses) && req.body.courses.length > 0)
      ? req.body.courses
      : (user?.classroomStarredCourses || []);

    if (coursesToSync.length === 0) {
      return res.json({
        added: 0,
        updated: 0,
        skipped: 0,
        coursesCount: 0,
        needsCourseSelection: true,
        lastSyncedAt: user?.classroomLastSyncedAt || null
      });
    }

    const accessToken = await getFreshClassroomAccessToken(req.user.id);
    const stats = await syncCoursesForUser(req.user.id, accessToken, coursesToSync);

    const lastSyncedAt = new Date();
    await User.findByIdAndUpdate(req.user.id, { $set: { classroomLastSyncedAt: lastSyncedAt } });

    res.json({
      ...stats,
      lastSyncedAt
    });
  } catch (error) {
    console.error('Classroom auto-sync error:', error);
    const status = error.status === 400 || error.status === 401 || error.status === 403 ? error.status : 500;
    res.status(status).json({
      needsReconnect: Boolean(error.needsReconnect),
      code: error.code,
      message: error.message || 'ไม่สามารถซิงค์ข้อมูลอัตโนมัติจาก Google Classroom ได้'
    });
  }
});

// POST /api/classroom/sync — manual/single-course sync (supports explicit accessToken or stored refresh token)
router.post('/sync', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    if (!check.allowed) {
      return res.status(403).json({ message: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานฟีเจอร์ซิงค์ Google Classroom' });
    }

    let accessToken = req.body && typeof req.body.accessToken === 'string' ? req.body.accessToken : '';
    if (!accessToken) {
      accessToken = await getFreshClassroomAccessToken(req.user.id);
    }

    const { course: singleCourse } = req.body || {};
    let courses = [];
    if (singleCourse && singleCourse.id) {
      courses = [{ id: singleCourse.id, name: singleCourse.name || 'Google Classroom' }];
    } else {
      courses = await fetchActiveCourses(accessToken);
    }

    const stats = await syncCoursesForUser(req.user.id, accessToken, courses);
    const lastSyncedAt = new Date();
    await User.findByIdAndUpdate(req.user.id, { $set: { classroomLastSyncedAt: lastSyncedAt } });

    res.json({
      ...stats,
      lastSyncedAt
    });
  } catch (error) {
    console.error('Classroom sync error:', error);
    const status = error.status === 400 || error.status === 401 || error.status === 403 ? error.status : 500;
    res.status(status).json({
      needsReconnect: Boolean(error.needsReconnect),
      code: error.code,
      message: error.message || 'ไม่สามารถซิงค์ข้อมูลจาก Google Classroom ได้'
    });
  }
});

module.exports = router;

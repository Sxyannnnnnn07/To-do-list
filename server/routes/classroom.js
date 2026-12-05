const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const User = require('../models/User');
const Task = require('../models/Task');

// All Classroom routes require JWT auth
router.use(auth);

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

  const user = await User.findById(userId).select('username email');
  if (!user) return { allowed: false, reason: 'user_not_found' };

  const userEmail = (user.email || '').trim().toLowerCase();
  const userName = (user.username || '').trim().toLowerCase();

  const isMatch = allowedList.includes(userEmail) || allowedList.includes(userName);
  return { allowed: isMatch, reason: isMatch ? 'ok' : 'forbidden' };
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

  // If dueTime is provided by Classroom API, it is in UTC; shift +7h for Bangkok.
  // If dueTime is omitted by Classroom API, treat dueDate as local date at 23:59.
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

// GET /api/classroom/status — check if current user is allowed to see/use Classroom Sync
router.get('/status', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    res.json(check);
  } catch (error) {
    console.error('Classroom status error:', error);
    res.status(500).json({ allowed: false, message: 'Server error' });
  }
});

// POST /api/classroom/courses — fetch active Google Classroom courses list for Course Picker
router.post('/courses', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    if (!check.allowed) {
      return res.status(403).json({ message: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานฟีเจอร์ซิงค์ Google Classroom' });
    }

    const { accessToken } = req.body;
    if (!accessToken || typeof accessToken !== 'string') {
      return res.status(400).json({ message: 'Missing Google Classroom access token' });
    }

    const coursesData = await fetchClassroomJSON(
      'https://classroom.googleapis.com/v1/courses?courseStates=ACTIVE&pageSize=100',
      accessToken
    );

    const courses = (coursesData.courses || [])
      .map(c => ({
        id: c.id,
        name: (c.name || 'ไม่มีชื่อวิชา').trim(),
        section: (c.section || '').trim()
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'th'));

    res.json({ courses });
  } catch (error) {
    console.error('Classroom courses error:', error);
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    res.status(status).json({
      message: error.message || 'ไม่สามารถดึงรายชื่อวิชาจาก Google Classroom ได้'
    });
  }
});

// POST /api/classroom/sync — read-only sync from Google Classroom into current user's tasks
// Supports syncing a single course `{ accessToken, course: { id, name } }` for real-time 1-100% progress,
// or all active courses if `course` is omitted.
router.post('/sync', async (req, res) => {
  try {
    const check = await isAllowedClassroomOwner(req.user.id);
    if (!check.allowed) {
      return res.status(403).json({ message: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานฟีเจอร์ซิงค์ Google Classroom' });
    }

    const { accessToken, course: singleCourse } = req.body;
    if (!accessToken || typeof accessToken !== 'string') {
      return res.status(400).json({ message: 'Missing Google Classroom access token' });
    }

    // 1. Determine courses to sync (single course or fetch all active courses)
    let courses = [];
    if (singleCourse && singleCourse.id) {
      courses = [{ id: singleCourse.id, name: singleCourse.name || 'Google Classroom' }];
    } else {
      const coursesData = await fetchClassroomJSON(
        'https://classroom.googleapis.com/v1/courses?courseStates=ACTIVE&pageSize=50',
        accessToken
      );
      courses = coursesData.courses || [];
    }

    if (courses.length === 0) {
      return res.json({ added: 0, updated: 0, skipped: 0, coursesCount: 0 });
    }

    // 2. Fetch coursework and student submissions in parallel across courses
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

    // 3. Upsert each assignment strictly scoped to req.user.id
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
        const isTurnedIn = submission && (submission.state === 'TURNED_IN' || submission.state === 'RETURNED');
        const { dueDate, dueTime } = convertGoogleDueToBangkok(work.dueDate, work.dueTime);
        const priority = computeAutoPriority(dueDate, dueTime, isTurnedIn);

        const cleanDetail = (work.description || '').trim().slice(0, 350);
        const subjectName = (course.name || 'Google Classroom').trim().slice(0, 80);

        const existing = await Task.findOne({
          userId: req.user.id,
          classroomWorkId
        });

        if (!existing) {
          await Task.create({
            userId: req.user.id,
            subject: subjectName,
            title: work.title.trim().slice(0, 140),
            detail: cleanDetail,
            dueDate,
            dueTime,
            priority,
            status: isTurnedIn ? 'completed' : 'pending',
            completedAt: isTurnedIn ? Date.now() : null,
            source: 'classroom',
            classroomWorkId,
            classroomUrl: work.alternateLink || null
          });
          added++;
        } else {
          let changed = false;
          if (existing.title !== work.title.trim().slice(0, 140)) {
            existing.title = work.title.trim().slice(0, 140);
            changed = true;
          }
          if (existing.dueDate !== dueDate || existing.dueTime !== dueTime) {
            existing.dueDate = dueDate;
            existing.dueTime = dueTime;
            changed = true;
          }
          if (work.alternateLink && existing.classroomUrl !== work.alternateLink) {
            existing.classroomUrl = work.alternateLink;
            changed = true;
          }
          // Auto-mark completed if student turned it in on Classroom
          if (isTurnedIn && existing.status !== 'completed') {
            existing.status = 'completed';
            existing.completedAt = Date.now();
            changed = true;
          }
          if (changed) {
            await existing.save();
            updated++;
          } else {
            skipped++;
          }
        }
      }
    }

    res.json({
      added,
      updated,
      skipped,
      coursesCount: courses.length
    });
  } catch (error) {
    console.error('Classroom sync error:', error);
    const status = error.status === 401 || error.status === 403 ? error.status : 500;
    res.status(status).json({
      message: error.message || 'ไม่สามารถซิงค์ข้อมูลจาก Google Classroom ได้'
    });
  }
});

module.exports = router;

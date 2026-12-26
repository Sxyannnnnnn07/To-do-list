const express = require('express');
const router = express.Router();
const Task = require('../models/Task');
const auth = require('../middleware/auth');

// All task routes are protected
router.use(auth);

// GET / - get all tasks for current user
router.get('/', async (req, res) => {
  try {
    const tasks = await Task.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .lean();
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// POST / - create new task
router.post('/', async (req, res) => {
  try {
    const { subject, title, detail, dueDate, dueTime, priority } = req.body;
    const newTask = new Task({
      userId: req.user.id,
      subject,
      title,
      detail,
      dueDate,
      dueTime,
      priority
    });
    const task = await newTask.save();
    res.status(201).json(task);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// PUT /:id - update task (single DB round-trip, scoped to req.user.id)
router.put('/:id', async (req, res) => {
  try {
    const allowedFields = ['subject', 'title', 'detail', 'dueDate', 'dueTime', 'priority', 'status', 'completedAt'];
    const updates = {};
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }

    const task = await Task.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { $set: updates },
      { new: true }
    ).lean();

    if (!task) return res.status(404).json({ message: 'Task not found' });
    res.json(task);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// PATCH /:id/toggle - toggle status (single atomic DB round-trip)
router.patch('/:id/toggle', async (req, res) => {
  try {
    const now = Date.now();
    const task = await Task.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      [
        {
          $set: {
            status: { $cond: [{ $eq: ['$status', 'pending'] }, 'completed', 'pending'] },
            completedAt: { $cond: [{ $eq: ['$status', 'pending'] }, now, null] }
          }
        }
      ],
      { new: true }
    ).lean();

    if (!task) return res.status(404).json({ message: 'Task not found' });
    res.json(task);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// DELETE / - delete all tasks (reset) for current user
router.delete('/', async (req, res) => {
  try {
    const filter = { userId: req.user.id };
    if (req.query.status === 'completed') {
      filter.status = 'completed';
    }
    const result = await Task.deleteMany(filter);
    res.json({ message: 'All tasks cleared', deletedCount: result.deletedCount });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// DELETE /:id - delete task (single DB round-trip, scoped to req.user.id)
router.delete('/:id', async (req, res) => {
  try {
    const task = await Task.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id
    }).lean();

    if (!task) return res.status(404).json({ message: 'Task not found' });
    res.json({ message: 'Task removed' });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;

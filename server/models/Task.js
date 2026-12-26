const mongoose = require('mongoose');

const TaskSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  subject: {
    type: String,
    required: true
  },
  title: {
    type: String,
    required: true
  },
  detail: {
    type: String,
    default: ''
  },
  dueDate: {
    type: String,
    default: ''
  },
  dueTime: {
    type: String,
    default: '23:59'
  },
  priority: {
    type: String,
    enum: ['high', 'medium', 'low'],
    default: 'medium'
  },
  status: {
    type: String,
    enum: ['pending', 'completed'],
    default: 'pending'
  },
  source: {
    type: String,
    enum: ['manual', 'classroom'],
    default: 'manual'
  },
  classroomWorkId: {
    type: String,
    default: null,
    index: true
  },
  classroomUrl: {
    type: String,
    default: null
  },
  completedAt: {
    type: Number,
    default: null
  },
  createdAt: {
    type: Number,
    default: Date.now
  }
});

// Compound indexes for fast user task listing and Google Classroom sync lookups
TaskSchema.index({ userId: 1, createdAt: -1 });
TaskSchema.index({ userId: 1, classroomWorkId: 1 });

module.exports = mongoose.model('Task', TaskSchema);

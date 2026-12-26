require('dotenv').config();
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const connectDB = require('./config/db');

// Warm up MongoDB connection on module load (cached across Vercel Serverless invocations)
connectDB().catch((err) => console.error('Initial DB warmup failed:', err.message));

const app = express();

// Middleware
app.use(cors());
app.use(compression());
app.use(express.json());

// Ensure MongoDB connection is ready before handling API requests
app.use('/api', async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    res.status(503).json({ message: 'Database connection unavailable' });
  }
});

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/classroom', require('./routes/classroom'));

// Serve static files with ETag-friendly caching (fixes Safari iOS stale cache without disabling 304)
app.use(
  express.static(path.join(__dirname, '../public'), {
    etag: true,
    setHeaders: (res, filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      if (ext === '.html' || filePath.endsWith('sw.js') || filePath.endsWith('manifest.json')) {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      } else if (['.js', '.css'].includes(ext)) {
        res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400');
      } else if (['.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico'].includes(ext)) {
        res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
      }
    }
  })
);

// Fall back to index.html with ETag revalidation
app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Start local HTTP server only when executed directly (skipped on Vercel Serverless)
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

module.exports = app;

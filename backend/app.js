
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');

const authRoutes = require('./routes/auth');
const adminOpportunityRoutes = require('./routes/adminOpportunities');
const opportunityRoutes = require('./routes/opportunities');

const {
  getDatabaseFailure,
  logDatabaseFailure
} = require('./utils/databaseErrors');

const app = express();

const DATABASE_UNAVAILABLE_MESSAGE =
  'Service temporarily unavailable. Please try again later.';

app.use(helmet());
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// API routes
app.use('/api', authRoutes);
app.use('/api/opportunities', opportunityRoutes);
app.use('/api/admin/opportunities', adminOpportunityRoutes);

// Serve React frontend in production
if (process.env.NODE_ENV === 'production') {
  const frontendPath = path.join(__dirname, '../frontend/dist');

  app.use(express.static(frontendPath));

  // React Router fallback
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return next();
    }

    res.sendFile(path.join(frontendPath, 'index.html'));
  });
}

// 404 middleware
app.use((req, res) => {
  res.status(404).json({
    error: { message: 'Route not found' }
  });
});

// Error-handling middleware
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { message: 'Invalid JSON body' }
    });
  }

  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      error: { message: 'Request body too large' }
    });
  }

  if (getDatabaseFailure(err)) {
    logDatabaseFailure(err);

    return res.status(503).json({
      error: { message: DATABASE_UNAVAILABLE_MESSAGE }
    });
  }

  console.error(err);

  return res.status(500).json({
    error: { message: 'Internal server error' }
  });
});

module.exports = app;

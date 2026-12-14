const http = require('http');
const env = require('./config/env');
const { connectDatabase } = require('./config/db');
const { createApp, corsOrigin } = require('./app');
const { initSocket } = require('./sockets');
const { startScheduler } = require('./jobs/scheduler');
const razorpay = require('./services/razorpayService');
const { getEmailMode } = require('./services/emailService');
const { useCloudinary } = require('./services/storageService');

const start = async () => {
  await connectDatabase();
  console.log('Connected to MongoDB');

  const app = createApp();
  const httpServer = http.createServer(app);
  initSocket(httpServer, corsOrigin);
  startScheduler();

  httpServer.listen(env.port, () => {
    console.log(`ParkBay API listening on http://localhost:${env.port}`);
    console.log(`  Payments: ${razorpay.isConfigured() ? 'Razorpay configured' : 'NOT configured (set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)'}`);
    console.log(`  Email:    ${getEmailMode() === 'smtp' ? 'SMTP' : 'console (emails are printed here; set SMTP_* to send real email)'}`);
    console.log(`  Photos:   ${useCloudinary() ? 'Cloudinary' : 'local disk (server/uploads)'}`);
  });
};

start().catch((error) => {
  console.error('Failed to start server:', error.message);
  process.exit(1);
});

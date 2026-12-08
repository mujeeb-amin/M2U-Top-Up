import { createServer } from 'node:http';
import { createApp } from '../src/create-app.js';

const server = createServer(createApp());
server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address();
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    const payload = await response.json();
    if (!response.ok || payload.status !== 'ok')
      throw new Error('Health check failed');
    console.log('Smoke check passed: GET /api/v1/health');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

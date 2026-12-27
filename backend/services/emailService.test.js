const assert = require('node:assert/strict');
const { after, test } = require('node:test');

const servicePath = require.resolve('./emailService');
const authPath = require.resolve('../routes/auth');
const originalServiceModule = require.cache[servicePath];
const originalAuthModule = require.cache[authPath];
const originalApiKey = process.env.RESEND_API_KEY;

process.env.RESEND_API_KEY = '';
delete require.cache[servicePath];
const emailService = require('./emailService');

after(() => {
  delete require.cache[authPath];
  if (originalAuthModule) {
    require.cache[authPath] = originalAuthModule;
  }

  delete require.cache[servicePath];
  if (originalServiceModule) {
    require.cache[servicePath] = originalServiceModule;
  }
  if (originalApiKey === undefined) {
    delete process.env.RESEND_API_KEY;
  } else {
    process.env.RESEND_API_KEY = originalApiKey;
  }
});

test('auth routes load without Resend credentials and email sends report the missing key', async () => {
  assert.doesNotThrow(() => require('../routes/auth'));

  const result = await emailService.sendOTPEmail(
    'student@example.com',
    '123456',
    'email_verification'
  );

  assert.equal(result.success, false);
  assert.match(result.error, /RESEND_API_KEY is missing/);
});

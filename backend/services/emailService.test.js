const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const nodemailer = require('nodemailer');

const servicePath = require.resolve('./emailService');
const authPath = require.resolve('../routes/auth');
const originalServiceModule = require.cache[servicePath];
const originalAuthModule = require.cache[authPath];
const originalCreateTransport = nodemailer.createTransport;
const originalMailjetConfig = {
  MAILJET_API_KEY: process.env.MAILJET_API_KEY,
  MAILJET_API_SECRET: process.env.MAILJET_API_SECRET,
  MAILJET_FROM_EMAIL: process.env.MAILJET_FROM_EMAIL
};

for (const key of Object.keys(originalMailjetConfig)) {
  process.env[key] = '';
}
delete require.cache[servicePath];
const emailService = require('./emailService');

after(() => {
  nodemailer.createTransport = originalCreateTransport;

  delete require.cache[authPath];
  if (originalAuthModule) {
    require.cache[authPath] = originalAuthModule;
  }

  delete require.cache[servicePath];
  if (originalServiceModule) {
    require.cache[servicePath] = originalServiceModule;
  }

  for (const [key, value] of Object.entries(originalMailjetConfig)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

test('auth routes load without Mailjet credentials and email sends report missing configuration', async () => {
  assert.doesNotThrow(() => require('../routes/auth'));

  const result = await emailService.sendOTPEmail(
    'student@example.com',
    '123456',
    'email_verification'
  );

  assert.equal(result.success, false);
  assert.match(result.error, /MAILJET_API_KEY/);
  assert.match(result.error, /MAILJET_API_SECRET/);
  assert.match(result.error, /MAILJET_FROM_EMAIL/);
});

test('OTP and password-reset emails use the configured Mailjet SMTP transport', async () => {
  process.env.MAILJET_API_KEY = 'test-mailjet-key';
  process.env.MAILJET_API_SECRET = 'test-mailjet-secret';
  process.env.MAILJET_FROM_EMAIL = 'NEXUS <noreply@example.com>';

  const sentMessages = [];
  nodemailer.createTransport = (configuration) => {
    assert.equal(configuration.host, 'in-v3.mailjet.com');
    assert.equal(configuration.port, 587);
    assert.equal(configuration.requireTLS, true);
    assert.equal(configuration.auth.user, 'test-mailjet-key');
    assert.equal(configuration.auth.pass, 'test-mailjet-secret');
    return {
      sendMail: async (message) => {
        sentMessages.push(message);
        return { messageId: `mailjet-${sentMessages.length}` };
      },
      verify: async () => true
    };
  };

  delete require.cache[servicePath];
  const configuredEmailService = require('./emailService');
  const otpResult = await configuredEmailService.sendOTPEmail(
    'student@example.com',
    '123456',
    'email_verification'
  );
  const passwordResetResult = await configuredEmailService.sendPasswordResetEmail(
    'student@example.com',
    'Student',
    'temporary-password'
  );

  assert.deepEqual(otpResult, { success: true, messageId: 'mailjet-1' });
  assert.deepEqual(passwordResetResult, { success: true, messageId: 'mailjet-2' });
  assert.equal(sentMessages.length, 2);
  assert.equal(sentMessages[0].from, process.env.MAILJET_FROM_EMAIL);
  assert.equal(sentMessages[0].subject, 'NEXUS - Verify Your Email Address');
  assert.match(sentMessages[0].html, /123456/);
  assert.equal(sentMessages[1].subject, 'NEXUS - Your Password Has Been Reset');
  assert.match(sentMessages[1].html, /temporary-password/);
});

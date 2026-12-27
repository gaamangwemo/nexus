const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const axios = require('axios');

const servicePath = require.resolve('./emailService');
const authPath = require.resolve('../routes/auth');
const originalServiceModule = require.cache[servicePath];
const originalAuthModule = require.cache[authPath];
const originalAxiosPost = axios.post;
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
  axios.post = originalAxiosPost;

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

test('OTP and password-reset emails use the Mailjet HTTPS Send API', async () => {
  process.env.MAILJET_API_KEY = 'test-mailjet-key';
  process.env.MAILJET_API_SECRET = 'test-mailjet-secret';
  process.env.MAILJET_FROM_EMAIL = 'NEXUS <noreply@example.com>';

  const sentMessages = [];
  axios.post = async (url, body, configuration) => {
    // Render blocks outbound SMTP (ports 25/465/587), so mail must go over HTTPS.
    assert.equal(url, 'https://api.mailjet.com/v3.1/send');
    assert.equal(configuration.auth.username, 'test-mailjet-key');
    assert.equal(configuration.auth.password, 'test-mailjet-secret');
    assert.ok(configuration.timeout > 0);

    const message = body.Messages[0];
    sentMessages.push(message);
    return {
      data: {
        Messages: [
          {
            Status: 'success',
            To: [{ Email: message.To[0].Email, MessageID: sentMessages.length }]
          }
        ]
      }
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

  assert.deepEqual(otpResult, { success: true, messageId: '1' });
  assert.deepEqual(passwordResetResult, { success: true, messageId: '2' });
  assert.equal(sentMessages.length, 2);
  assert.equal(sentMessages[0].From.Email, 'noreply@example.com');
  assert.equal(sentMessages[0].From.Name, 'NEXUS');
  assert.equal(sentMessages[0].To[0].Email, 'student@example.com');
  assert.equal(sentMessages[0].Subject, 'NEXUS - Verify Your Email Address');
  assert.match(sentMessages[0].HTMLPart, /123456/);
  assert.equal(sentMessages[1].Subject, 'NEXUS - Your Password Has Been Reset');
  assert.match(sentMessages[1].HTMLPart, /temporary-password/);
});


test('a Mailjet API rejection surfaces the API message instead of hanging', async () => {
  process.env.MAILJET_API_KEY = 'test-mailjet-key';
  process.env.MAILJET_API_SECRET = 'test-mailjet-secret';
  process.env.MAILJET_FROM_EMAIL = 'NEXUS <noreply@example.com>';

  axios.post = async () => {
    const error = new Error('Request failed with status code 400');
    error.response = {
      status: 400,
      data: { StatusCode: 400, ErrorMessage: 'Sender address is not valid' }
    };
    throw error;
  };

  delete require.cache[servicePath];
  const failingEmailService = require('./emailService');
  const result = await failingEmailService.sendOTPEmail(
    'student@example.com',
    '123456',
    'email_verification'
  );

  assert.equal(result.success, false);
  assert.match(result.error, /Sender address is not valid/);
});

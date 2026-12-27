const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const { after, beforeEach, test } = require('node:test');
const express = require('express');

const state = {};
const fakeUser = {
  findByEmail: async () => state.verifiedUser,
  findByStudentId: async () => state.studentIdUser,
  findUnverifiedByEmail: async () => state.unverifiedUser,
  updateUnverifiedRegistration: async (id, userData) => {
    state.updatedRegistration = { id, userData };
    return state.unverifiedUser;
  },
  createUnverified: async (userData) => {
    state.createdRegistration = userData;
    return { id: 'new-user' };
  }
};
const fakeOtp = {
  getOTPAttempts: async () => 0,
  createEmailOTP: async () => ({ otp_code: '123456' })
};
const fakeUpload = () => ({
  single: () => (req, res, next) => next()
});

const mockedModules = new Map([
  [require.resolve('../models/User'), fakeUser],
  [require.resolve('../models/OTP'), fakeOtp],
  [require.resolve('../models/PasswordReset'), {}],
  [require.resolve('../services/emailService'), {
    sendOTPEmail: async () => {
      state.sentEmailCount += 1;
      return { success: true };
    }
  }],
  [require.resolve('../middleware/auth'), {
    generateToken: () => 'test-token',
    authenticateToken: (req, res, next) => next()
  }],
  [require.resolve('../middleware/upload'), {
    uploadProfilePicture: fakeUpload(),
    uploadTranscript: fakeUpload(),
    uploadToCloudinary: async () => '',
    cloudinary: { uploader: { destroy: async () => ({}) } }
  }],
  [require.resolve('../jobs/matchingJobs'), {
    triggerMatchingJobsOnLogin: async () => {}
  }]
]);
const originalModules = new Map();

for (const [filename, exports] of mockedModules) {
  originalModules.set(filename, require.cache[filename]);
  const mockModule = new Module(filename);
  mockModule.filename = filename;
  mockModule.loaded = true;
  mockModule.exports = exports;
  require.cache[filename] = mockModule;
}

const authPath = require.resolve('./auth');
const originalAuthModule = require.cache[authPath];
delete require.cache[authPath];
const authRouter = require('./auth');

const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);

beforeEach(() => {
  Object.assign(state, {
    verifiedUser: null,
    unverifiedUser: null,
    studentIdUser: null,
    updatedRegistration: null,
    createdRegistration: null,
    sentEmailCount: 0
  });
});

after(() => {
  delete require.cache[authPath];
  if (originalAuthModule) {
    require.cache[authPath] = originalAuthModule;
  }

  for (const [filename, originalModule] of originalModules) {
    delete require.cache[filename];
    if (originalModule) {
      require.cache[filename] = originalModule;
    }
  }
});

async function register(payload = {}) {
  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const { port } = server.address();
    return await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentId: '202200358',
        email: 'student@example.com',
        password: 'StrongPass123',
        firstName: 'Test',
        lastName: 'Student',
        degreeProgram: 'Computer Science',
        yearOfStudy: 3,
        ...payload
      })
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test('retries signup for the same unverified email and student ID', async () => {
  const pendingUser = {
    id: 'pending-user',
    email: 'student@example.com',
    student_id: '202200358',
    email_verified: false
  };
  state.unverifiedUser = pendingUser;
  state.studentIdUser = pendingUser;

  const response = await register();
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.nextStep, 'verify-email');
  assert.equal(state.updatedRegistration.id, pendingUser.id);
  assert.equal(state.updatedRegistration.userData.password, 'StrongPass123');
  assert.equal(state.createdRegistration, null);
  assert.equal(state.sentEmailCount, 1);
});

test('rejects a student ID belonging to another account', async () => {
  state.studentIdUser = {
    id: 'another-user',
    student_id: '202200358'
  };

  const response = await register();
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.match(body.message, /student ID already exists/i);
  assert.equal(state.sentEmailCount, 0);
});

test('rejects changing the student ID on a pending email registration', async () => {
  state.unverifiedUser = {
    id: 'pending-user',
    email: 'student@example.com',
    student_id: '202200358',
    email_verified: false
  };

  const response = await register({ studentId: '202200359' });
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.match(body.message, /different student ID/i);
  assert.equal(state.sentEmailCount, 0);
});

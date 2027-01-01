/**
 * Reproduction test: a weak password on signup must produce a specific,
 * actionable error message - not the generic "Validation failed".
 *
 * Runs the real auth router through express and asserts on the response body.
 * The validation middleware rejects the request before any DB query runs, so
 * no database is needed.
 *
 * Run with: node tests/register-error-message.test.js
 */
const assert = require('assert');
const express = require('express');
const authRouter = require('../routes/auth');

const VALID_BODY = {
  studentId: '202200358',
  email: 'student@example.com',
  firstName: 'Mothusi',
  lastName: 'Gaamangwe',
  degreeProgram: 'Computer Science',
  yearOfStudy: '3',
};

async function postRegister(body) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);

  const server = app.listen(0);
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const raw = await response.text();
    let json = null;
    try {
      json = JSON.parse(raw);
    } catch {
      json = null;
    }
    return { status: response.status, body: json, raw };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const cases = [
  {
    name: 'too short',
    password: 'Ab1',
    expect: /8 characters/i,
  },
  {
    name: 'no uppercase',
    password: 'lowercase1',
    expect: /uppercase/i,
  },
  {
    name: 'no number',
    password: 'NoNumbersHere',
    expect: /number/i,
  },
];

(async () => {
  const failures = [];

  for (const testCase of cases) {
    const result = await postRegister({ ...VALID_BODY, password: testCase.password });
    const message = result.body && result.body.message ? result.body.message : '';

    const statusOk = result.status === 400;
    const notGeneric = message.trim().toLowerCase() !== 'validation failed';
    const mentionsProblem = testCase.expect.test(message);

    console.log(`\n[${testCase.name}] password=${JSON.stringify(testCase.password)}`);
    console.log(`  status: ${result.status}`);
    console.log(`  message: ${JSON.stringify(message)}`);

    if (!statusOk) failures.push(`${testCase.name}: expected status 400, got ${result.status}`);
    if (!notGeneric) failures.push(`${testCase.name}: message is the generic "Validation failed"`);
    if (!mentionsProblem) {
      failures.push(`${testCase.name}: message does not explain the password rule (${testCase.expect})`);
    }
  }

  if (failures.length > 0) {
    console.error('\nFAIL');
    for (const failure of failures) console.error(` - ${failure}`);
    process.exit(1);
  }

  console.log('\nPASS - weak-password errors explain what is wrong');
  process.exit(0);
})().catch((error) => {
  console.error('Test crashed:', error);
  process.exit(1);
});

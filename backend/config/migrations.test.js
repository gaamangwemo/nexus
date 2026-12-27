const assert = require('node:assert/strict');
const Module = require('node:module');
const { after, test } = require('node:test');

const databasePath = require.resolve('./database');
const migrationsPath = require.resolve('./migrations');
const originalDatabaseModule = require.cache[databasePath];
let queryResults = [];
const queryCalls = [];

async function mockQuery(sql) {
  queryCalls.push(sql);
  const result = queryResults.shift();
  if (result instanceof Error) throw result;
  return result || { rows: [] };
}

const databaseModule = new Module(databasePath);
databaseModule.filename = databasePath;
databaseModule.loaded = true;
databaseModule.exports = { query: mockQuery };
require.cache[databasePath] = databaseModule;
delete require.cache[migrationsPath];
const { runStartupMigrations } = require('./migrations');

after(() => {
  delete require.cache[migrationsPath];
  if (originalDatabaseModule) {
    require.cache[databasePath] = originalDatabaseModule;
  } else {
    delete require.cache[databasePath];
  }
});

test('applies the base schema only to a completely empty database', async () => {
  queryCalls.length = 0;
  queryResults = [{ rows: [{ users_table: null, has_tables: false }] }];

  await runStartupMigrations();

  assert.match(queryCalls[0], /to_regclass\('public\.users'\)/);
  assert.match(queryCalls[1], /CREATE TABLE users/);
  assert.ok(queryCalls.length > 2, 'incremental migrations should run after the base schema');
});

test('does not apply the base schema when users already exists', async () => {
  queryCalls.length = 0;
  queryResults = [{ rows: [{ users_table: 'users', has_tables: true }] }];

  await runStartupMigrations();

  assert.doesNotMatch(queryCalls[1], /CREATE TABLE users/);
});

test('refuses to bootstrap a partially initialized database', async () => {
  queryCalls.length = 0;
  queryResults = [{ rows: [{ users_table: null, has_tables: true }] }];

  await assert.rejects(runStartupMigrations(), /no public\.users table/);
  assert.equal(queryCalls.length, 1);
});

test('stops startup when an incremental migration fails', async () => {
  queryCalls.length = 0;
  queryResults = [
    { rows: [{ users_table: 'users', has_tables: true }] },
    new Error('migration failed'),
  ];

  await assert.rejects(runStartupMigrations(), /migration failed/);
  assert.equal(queryCalls.length, 2);
});

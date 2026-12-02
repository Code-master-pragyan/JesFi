const assert = require('assert');
const { bootstrapSuperAdmin } = require('./scripts/create-super-admin');

async function runTests() {
  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      failed++;
    }
  }

  function createMocks(initialUsers = []) {
    const users = [...initialUsers];
    let connected = false;
    let disconnected = false;

    const mongooseLib = {
      connection: {
        get readyState() {
          return connected ? 1 : 0;
        },
      },
      async connect() {
        connected = true;
      },
      async disconnect() {
        connected = false;
        disconnected = true;
      },
    };

    const bcryptLib = {
      async hash(pw, rounds) {
        return `mock_hash_${rounds}_${pw.length}`;
      },
    };

    const UserModel = {
      async findOne({ email }) {
        return users.find((u) => u.email === email) || null;
      },
      async create(doc) {
        const created = { _id: `user_${users.length + 1}`, ...doc };
        users.push(created);
        return created;
      },
    };

    return {
      users,
      mongooseLib,
      bcryptLib,
      UserModel,
      wasDisconnected: () => disconnected,
    };
  }

  console.log('=== JesFi Super Admin Bootstrap Tests ===');

  await test('1. Fails when required env variables are missing', async () => {
    const mocks = createMocks();
    await assert.rejects(
      () => bootstrapSuperAdmin({ MONGODB_URI: 'mongodb://mock/test' }, mocks),
      /Missing required environment variable/
    );
    assert.strictEqual(mocks.users.length, 0);
  });

  await test('2. Fails on invalid email or weak password', async () => {
    const mocks = createMocks();
    await assert.rejects(
      () =>
        bootstrapSuperAdmin(
          {
            MONGODB_URI: 'mongodb://mock/test',
            SUPER_ADMIN_EMAIL: 'not-an-email',
            SUPER_ADMIN_PASSWORD: 'StrongPassword123',
            SUPER_ADMIN_NAME: 'Admin',
          },
          mocks
        ),
      /valid email/
    );

    await assert.rejects(
      () =>
        bootstrapSuperAdmin(
          {
            MONGODB_URI: 'mongodb://mock/test',
            SUPER_ADMIN_EMAIL: 'admin@jesfi.in',
            SUPER_ADMIN_PASSWORD: 'weak',
            SUPER_ADMIN_NAME: 'Admin',
          },
          mocks
        ),
      /at least 10 characters/
    );
  });

  await test('3. Refuses to overwrite an existing email and closes connection', async () => {
    const mocks = createMocks([
      { _id: 'existing_1', email: 'admin@jesfi.in', role: 'shop_manager', passwordHash: 'old_hash' },
    ]);
    await assert.rejects(
      () =>
        bootstrapSuperAdmin(
          {
            MONGODB_URI: 'mongodb://mock/test',
            SUPER_ADMIN_EMAIL: 'ADMIN@jesfi.in',
            SUPER_ADMIN_PASSWORD: 'StrongPassword123',
            SUPER_ADMIN_NAME: 'Admin',
          },
          mocks
        ),
      /Refusing to overwrite existing account/
    );
    assert.strictEqual(mocks.users[0].role, 'shop_manager');
    assert.strictEqual(mocks.users[0].passwordHash, 'old_hash');
    assert.strictEqual(mocks.wasDisconnected(), true);
  });

  await test('4. Creates exactly one super_admin user and closes connection', async () => {
    const mocks = createMocks();
    const res = await bootstrapSuperAdmin(
      {
        MONGODB_URI: 'mongodb://mock/test',
        SUPER_ADMIN_EMAIL: 'Admin@JesFi.in',
        SUPER_ADMIN_PASSWORD: 'StrongPassword123',
        SUPER_ADMIN_NAME: 'JesFi Super Admin',
      },
      mocks
    );
    assert.strictEqual(res.email, 'admin@jesfi.in');
    assert.strictEqual(res.role, 'super_admin');
    assert.strictEqual(mocks.users.length, 1);
    assert.strictEqual(mocks.users[0].isActive, true);
    assert.strictEqual(mocks.wasDisconnected(), true);
  });

  await test('5. Duplicate execution fails safely without modifying the created user', async () => {
    const mocks = createMocks();
    const env = {
      MONGODB_URI: 'mongodb://mock/test',
      SUPER_ADMIN_EMAIL: 'admin@jesfi.in',
      SUPER_ADMIN_PASSWORD: 'StrongPassword123',
      SUPER_ADMIN_NAME: 'JesFi Super Admin',
    };
    await bootstrapSuperAdmin(env, mocks);
    await assert.rejects(() => bootstrapSuperAdmin(env, mocks), /Refusing to overwrite/);
    assert.strictEqual(mocks.users.length, 1);
    assert.strictEqual(mocks.wasDisconnected(), true);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();

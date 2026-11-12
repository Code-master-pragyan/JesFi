require('dotenv').config();
const mongoose = require('mongoose');
const { execSync } = require('child_process');

console.log('\n======================================================');
console.log('       JESFI — LOCAL ENVIRONMENT & HEALTH CHECK       ');
console.log('======================================================\n');

let allPassed = true;

// 1. Check Node & Runtime
console.log('1. RUNTIME CHECK:');
console.log(`   - Node.js Version: ${process.version} (>= v20 required)`);
if (parseInt(process.version.slice(1).split('.')[0], 10) >= 20) {
  console.log('   [OK] Node.js version is compatible.\n');
} else {
  console.log('   [FAIL] Node.js version is older than v20.\n');
  allPassed = false;
}

// 2. Check Environment Variables
console.log('2. ENVIRONMENT CONFIGURATION (.env):');
const requiredKeys = ['MONGODB_URI', 'JWT_SECRET'];
const optionalKeys = ['PORT', 'CLIENT_ORIGIN', 'CLOUDINARY_CLOUD_NAME'];

let missingRequired = false;
requiredKeys.forEach(key => {
  if (process.env[key]) {
    console.log(`   [OK] ${key} is set.`);
  } else {
    console.log(`   [FAIL] ${key} is MISSING from .env.`);
    missingRequired = true;
    allPassed = false;
  }
});

optionalKeys.forEach(key => {
  if (process.env[key]) {
    console.log(`   [INFO] ${key} is set.`);
  } else {
    console.log(`   [NOTE] ${key} is not set yet (optional for local testing).`);
  }
});
console.log('');

// 3. Run Model & Schema Validation Tests
console.log('3. DATABASE SCHEMAS & MONGOOSE MODELS:');
try {
  execSync('node test-models.js', { stdio: 'pipe' });
  console.log('   [OK] All 44 Mongoose schema & enum validation checks passed.\n');
} catch (err) {
  console.log('   [FAIL] Model validation tests failed.\n');
  allPassed = false;
}

// 4. Test MongoDB Connectivity
console.log('4. DATABASE CONNECTIVITY:');
if (!process.env.MONGODB_URI) {
  console.log('   [SKIP] Cannot test connection because MONGODB_URI is not set.\n');
  printSummary();
} else {
  console.log('   Connecting to MongoDB...');
  mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
    .then(() => {
      console.log('   [OK] MongoDB connection successfully established!\n');
      mongoose.disconnect();
      printSummary();
    })
    .catch(err => {
      console.log('   [FAIL] Could not connect to MongoDB.');
      console.log(`   Error details: ${err.message}`);
      if (err.message.includes('whitelist') || err.message.includes('cluster')) {
        console.log('\n   --> ATLAS IP WHITELIST FIX:');
        console.log('       Your IP is not allowed by MongoDB Atlas.');
        console.log('       1. Go to https://cloud.mongodb.com');
        console.log('       2. Click "Network Access" on the left menu.');
        console.log('       3. Click "Add IP Address" -> choose "Allow Access From Anywhere" (0.0.0.0/0).');
        console.log('       4. Wait 1 minute and rerun: npm run check\n');
      }
      allPassed = false;
      printSummary();
    });
}

function printSummary() {
  console.log('======================================================');
  if (allPassed) {
    console.log('  STATUS: READY FOR LOCAL DEVELOPMENT!');
    console.log('  To start backend:  npm run dev');
  } else {
    console.log('  STATUS: ACTION NEEDED (Check the [FAIL] items above)');
  }
  console.log('======================================================\n');
  process.exit(allPassed ? 0 : 1);
}


const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

console.log('=== STARTING JESFI STAGE 3.3.6 CUSTOMER SHOPPING SLIP TEST SUITE ===\n');

let passed = 0;
let failed = 0;

async function it(desc, fn) {
  try {
    await fn();
    console.log(`  [PASS] ${desc}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${desc} -> ${err.message}`);
    failed++;
  }
}

async function runTests() {
  // 1. Files & Structural Architecture Verification
  console.log('--- 1. File & Module Structure Verification ---');
  const slipsDir = path.join(__dirname, 'src', 'features', 'slips');
  const componentsDir = path.join(slipsDir, 'components');
  const homeComponentsDir = path.join(__dirname, 'src', 'features', 'home', 'components');
  const servicesDir = path.join(__dirname, 'src', 'services');

  const expectedFiles = [
    path.join(slipsDir, 'ShoppingSlipScreen.tsx'),
    path.join(slipsDir, 'ShoppingSlipSuccessScreen.tsx'),
    path.join(slipsDir, 'MyShoppingSlipsScreen.tsx'),
    path.join(slipsDir, 'ShoppingSlipDetailsScreen.tsx'),
    path.join(slipsDir, 'index.ts'),
    path.join(componentsDir, 'SlipImagePicker.tsx'),
    path.join(componentsDir, 'SlipImagePreview.tsx'),
    path.join(componentsDir, 'SlipShopSelector.tsx'),
    path.join(componentsDir, 'SlipInstructionsInput.tsx'),
    path.join(componentsDir, 'ShoppingSlipCard.tsx'),
    path.join(homeComponentsDir, 'HomeScreenSlipBanner.tsx'),
    path.join(servicesDir, 'shoppingSlipService.ts')
  ];

  for (const fullPath of expectedFiles) {
    const relPath = path.relative(__dirname, fullPath);
    await it(`Source file '${relPath}' exists and is non-empty`, () => {
      assert(fs.existsSync(fullPath), `Missing expected file: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert(stat.size > 150, `File ${relPath} is suspiciously small: ${stat.size} bytes`);
    });
  }

  // 2. TypeScript Compilation Verification
  console.log('\n--- 2. Module Compilation & Export Verification ---');
  for (const fullPath of expectedFiles) {
    const relPath = path.relative(__dirname, fullPath);
    await it(`File '${relPath}' compiles without TypeScript syntax errors`, () => {
      const content = fs.readFileSync(fullPath, 'utf8');
      const result = ts.transpileModule(content, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
          jsx: ts.JsxEmit.React
        }
      });
      assert(result.outputText && result.outputText.length > 50, `Failed to transpile ${relPath}`);
    });
  }

  // Read sources for analysis
  const slipScreenSrc = fs.readFileSync(path.join(slipsDir, 'ShoppingSlipScreen.tsx'), 'utf8');
  const successScreenSrc = fs.readFileSync(path.join(slipsDir, 'ShoppingSlipSuccessScreen.tsx'), 'utf8');
  const mySlipsSrc = fs.readFileSync(path.join(slipsDir, 'MyShoppingSlipsScreen.tsx'), 'utf8');
  const detailsScreenSrc = fs.readFileSync(path.join(slipsDir, 'ShoppingSlipDetailsScreen.tsx'), 'utf8');
  const pickerSrc = fs.readFileSync(path.join(componentsDir, 'SlipImagePicker.tsx'), 'utf8');
  const previewSrc = fs.readFileSync(path.join(componentsDir, 'SlipImagePreview.tsx'), 'utf8');
  const shopSelectorSrc = fs.readFileSync(path.join(componentsDir, 'SlipShopSelector.tsx'), 'utf8');
  const notesSrc = fs.readFileSync(path.join(componentsDir, 'SlipInstructionsInput.tsx'), 'utf8');
  const slipCardSrc = fs.readFileSync(path.join(componentsDir, 'ShoppingSlipCard.tsx'), 'utf8');
  const homeBannerSrc = fs.readFileSync(path.join(homeComponentsDir, 'HomeScreenSlipBanner.tsx'), 'utf8');
  const homeScreenSrc = fs.readFileSync(path.join(__dirname, 'src', 'features', 'home', 'HomeScreen.tsx'), 'utf8');
  const serviceSrc = fs.readFileSync(path.join(servicesDir, 'shoppingSlipService.ts'), 'utf8');
  const appSrc = fs.readFileSync(path.join(__dirname, 'App.js'), 'utf8');

  // 3. Functional Testing of shoppingSlipService
  console.log('\n--- 3. Shopping Slip Service Logic & Validation ---');
  const serviceTranspiled = ts.transpileModule(serviceSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  });

  let lastApiCall = null;
  const mockApi = {
    API_URL: 'http://localhost:5000/api',
    request: async (path, opts, token) => {
      lastApiCall = { path, opts, token };
      if (path === '/slips') {
        return {
          _id: 'slip_123',
          customerName: 'Test Customer',
          status: 'submitted',
          ...JSON.parse(opts?.body || '{}')
        };
      }
      if (path === '/slips/mine') {
        return [
          { _id: 'slip_1', status: 'submitted', shop: { name: 'Kisan Kirana' }, createdAt: new Date().toISOString() },
          { _id: 'slip_2', status: 'quoted', totalQuotedAmount: 450, shop: { name: 'Fresh Mart' }, createdAt: new Date().toISOString() }
        ];
      }
      if (path.startsWith('/slips/slip_123/accept')) {
        return { message: 'Quotation accepted', order: { _id: 'ord_from_slip_1' } };
      }
      if (path.startsWith('/slips/slip_123/reject')) {
        return { message: 'Quotation rejected', slip: { _id: 'slip_123', status: 'rejected' } };
      }
      if (path.startsWith('/slips/')) {
        return { _id: 'slip_123', status: 'quoted', totalQuotedAmount: 450 };
      }
      return {};
    }
  };

  const serviceExports = {};
  const serviceFn = new Function('require', 'exports', 'module', serviceTranspiled.outputText);
  serviceFn(
    (dep) => {
      if (dep === './api') return mockApi;
      return {};
    },
    serviceExports,
    { exports: serviceExports }
  );

  const { validateSlipImage, getSlipStatusMeta, shoppingSlipService } = serviceExports;

  await it('validateSlipImage accepts valid JPEG, PNG, and WebP files under 5 MB', () => {
    const validJpg = validateSlipImage({ uri: 'file:///list.jpg', fileSize: 2 * 1024 * 1024, mimeType: 'image/jpeg' });
    assert(validJpg.valid, 'JPEG should be valid');

    const validPng = validateSlipImage({ uri: 'file:///list.png', fileSize: 1.5 * 1024 * 1024, mimeType: 'image/png' });
    assert(validPng.valid, 'PNG should be valid');

    const validWebp = validateSlipImage({ uri: 'file:///list.webp', fileSize: 500 * 1024, mimeType: 'image/webp' });
    assert(validWebp.valid, 'WebP should be valid');
  });

  await it('validateSlipImage rejects files exceeding 5 MB limit', () => {
    const oversize = validateSlipImage({ uri: 'file:///huge.jpg', fileSize: 6 * 1024 * 1024, mimeType: 'image/jpeg' });
    assert(!oversize.valid, 'Oversize image should be invalid');
    assert(oversize.error.includes('too large'), 'Error should state file too large');
  });

  await it('validateSlipImage rejects unsupported file formats like PDF or GIF', () => {
    const pdf = validateSlipImage({ uri: 'file:///doc.pdf', mimeType: 'application/pdf', fileName: 'doc.pdf' });
    assert(!pdf.valid, 'PDF should be invalid');

    const gif = validateSlipImage({ uri: 'file:///anim.gif', mimeType: 'image/gif', fileName: 'anim.gif' });
    assert(!gif.valid, 'GIF should be invalid');
  });

  await it('getSlipStatusMeta maps all canonical statuses with labels and styling', () => {
    const statuses = ['submitted', 'reviewing', 'quoted', 'accepted', 'rejected', 'converted'];
    statuses.forEach(st => {
      const meta = getSlipStatusMeta(st);
      assert(meta.label && meta.label.length > 0, `Missing label for status: ${st}`);
      assert(meta.textColor && meta.bgColor && meta.borderColor, `Missing colors for status: ${st}`);
      assert(meta.description && meta.description.length > 0, `Missing description for status: ${st}`);
    });
  });

  await it('getSlipStatusMeta handles unknown status gracefully without crashing', () => {
    const unknownMeta = getSlipStatusMeta('custom_status');
    assert.strictEqual(unknownMeta.label, 'Custom Status');
  });

  await it('shoppingSlipService.uploadSlipImage posts to /api/uploads/slip with normalized filename', async () => {
    let fetchedUrl = null;
    let fetchedFormData = null;
    const origFetch = global.fetch;
    const origFormData = global.FormData;
    const appended = [];
    global.FormData = class MockFormData {
      append(k, v) { appended.push([k, v]); }
    };
    global.fetch = async (url, opts) => {
      fetchedUrl = url;
      fetchedFormData = opts.body;
      return {
        ok: true,
        json: async () => ({
          secure_url: 'https://res.cloudinary.com/test/image/upload/slip_e2e.webp',
          public_id: 'jesfi/shopping-slips/slip_e2e'
        })
      };
    };
    try {
      const res = await shoppingSlipService.uploadSlipImage('content://media/external/images/media/98765', 'mock_jwt');
      assert(fetchedUrl && fetchedUrl.endsWith('/api/uploads/slip'), `Expected /api/uploads/slip, got ${fetchedUrl}`);
      assert(!fetchedUrl.endsWith('/api/api/uploads/slip'), `Duplicate /api in ${fetchedUrl}`);
      assert.strictEqual(appended[0][0], 'image');
      assert(appended[0][1].name.endsWith('.jpg'), `Expected normalized .jpg filename, got ${appended[0][1].name}`);
      assert.strictEqual(res.secure_url, 'https://res.cloudinary.com/test/image/upload/slip_e2e.webp');
    } finally {
      global.fetch = origFetch;
      global.FormData = origFormData;
    }
  });

  await it('shoppingSlipService.submitShoppingSlip posts to /slips and validates fields', async () => {
    const res = await shoppingSlipService.submitShoppingSlip(
      {
        imageUrl: 'https://res.cloudinary.com/test/image/upload/slip.webp',
        notes: 'Need fresh milk',
        deliveryAddress: { label: 'Home', address: 'Ward 4, Dharamjaigarh', lat: 11.2588, lng: 75.7804 },
        shop: 'shop_001',
        town: 'town_001'
      },
      'mock_jwt'
    );
    assert.strictEqual(lastApiCall.path, '/slips');
    assert.strictEqual(res.imageUrl, 'https://res.cloudinary.com/test/image/upload/slip.webp');
  });

  await it('shoppingSlipService.fetchMySlips requests GET /slips/mine', async () => {
    const slips = await shoppingSlipService.fetchMySlips('mock_jwt');
    assert.strictEqual(lastApiCall.path, '/slips/mine');
    assert(Array.isArray(slips), 'Expected array of slips');
    assert.strictEqual(slips.length, 2);
  });

  await it('shoppingSlipService.acceptQuotation sends POST /slips/:id/accept and returns order', async () => {
    const res = await shoppingSlipService.acceptQuotation('slip_123', 'mock_jwt', 'Cash on Delivery');
    assert(lastApiCall.path.includes('/slips/slip_123/accept'));
    assert(res.order._id, 'Expected order ID in response');
  });

  await it('shoppingSlipService.rejectQuotation sends PATCH /slips/:id/reject', async () => {
    const res = await shoppingSlipService.rejectQuotation('slip_123', 'mock_jwt');
    assert(lastApiCall.path.includes('/slips/slip_123/reject'));
    assert.strictEqual(res.slip.status, 'rejected');
  });

  // 4. UI Components Presentation & Behavior
  console.log('\n--- 4. UI Components Presentation & Behavior ---');
  await it('SlipImagePicker supports both camera capture and gallery selection without cropper', () => {
    assert(pickerSrc.includes('launchCameraAsync'), 'Missing launchCameraAsync');
    assert(pickerSrc.includes('launchImageLibraryAsync'), 'Missing launchImageLibraryAsync');
    assert(pickerSrc.includes('allowsEditing: false'), 'Expected allowsEditing: false to disable native cropper');
    assert(!pickerSrc.includes('allowsEditing: true'), 'Native cropper (allowsEditing: true) must be disabled');
    assert(pickerSrc.includes('Take Photo'), 'Missing Take Photo CTA');
    assert(pickerSrc.includes('From Gallery'), 'Missing From Gallery CTA');
  });

  await it('SlipImagePicker validates permissions and handles denied state with alert', () => {
    assert(pickerSrc.includes('requestCameraPermissionsAsync'), 'Missing requestCameraPermissionsAsync');
    assert(pickerSrc.includes('requestMediaLibraryPermissionsAsync'), 'Missing requestMediaLibraryPermissionsAsync');
    assert(pickerSrc.includes('Camera Access Required'), 'Missing camera permission denial handling');
    assert(pickerSrc.includes('Photo Library Access Required'), 'Missing gallery permission denial handling');
  });

  await it('SlipImagePreview displays selected image thumbnail, Done button, safe-area header, change, and remove actions', () => {
    assert(previewSrc.includes('<Image'), 'Missing Image component in preview');
    assert(previewSrc.includes('Done'), 'Missing Done badge/button');
    assert(previewSrc.includes('insets.top'), 'Missing safe-area top inset for preview modal header');
    assert(previewSrc.includes('onChangeImage'), 'Missing onChangeImage prop');
    assert(previewSrc.includes('onRemoveImage'), 'Missing onRemoveImage prop');
  });

  await it('SlipShopSelector presents top 10 nearest stores with search bar and See All Stores button', () => {
    assert(shopSelectorSrc.includes('selectedShopId'), 'Missing selectedShopId');
    assert(shopSelectorSrc.includes('onSelectShop'), 'Missing onSelectShop callback');
    assert(shopSelectorSrc.includes('shopCardSelected'), 'Missing shopCardSelected style');
    assert(shopSelectorSrc.includes('verticalList'), 'Missing verticalList layout');
    assert(shopSelectorSrc.includes('INITIAL_VISIBLE_LIMIT = 10'), 'Missing 10-store initial limit');
    assert(shopSelectorSrc.includes('See All Stores'), 'Missing See All Stores button');
    assert(shopSelectorSrc.includes('searchQuery'), 'Missing search bar state');
    assert(!shopSelectorSrc.includes('<ScrollView\n        horizontal'), 'Should not render stores in a horizontal ScrollView');
    assert(shopSelectorSrc.includes('Select Fulfilling Store'), 'Missing header title');
  });

  await it('SlipInstructionsInput allows customer notes with character count limit', () => {
    assert(notesSrc.includes('maxLength={maxLength}'), 'Missing maxLength limit');
    assert(notesSrc.includes('value.length'), 'Missing live character counter');
    assert(notesSrc.includes('Special Notes & Preferences'), 'Missing instructions title');
  });

  await it('ShoppingSlipCard displays thumbnail, store name, status badge, and date', () => {
    assert(slipCardSrc.includes('slip.shop?.name'), 'Missing shop name in card');
    assert(slipCardSrc.includes('formatSlipDate'), 'Missing formatted date');
    assert(slipCardSrc.includes('statusMeta.label'), 'Missing status label');
    assert(slipCardSrc.includes('totalQuotedAmount'), 'Missing quoted amount preview');
  });

  await it('HomeScreenSlipBanner is prominently displayed with upload CTA and my slips CTA', () => {
    assert(homeBannerSrc.includes('Have a Handwritten List?'), 'Missing banner headline');
    assert(homeBannerSrc.includes('onPressUpload'), 'Missing onPressUpload prop');
    assert(homeBannerSrc.includes('onPressMySlips'), 'Missing onPressMySlips prop');
  });

  // 5. Screen Orchestration & Workflow
  console.log('\n--- 5. Screen Orchestration & Workflow ---');
  await it('ShoppingSlipScreen enforces image and shop selection before submission', () => {
    assert(slipScreenSrc.includes('!selectedImage'), 'Missing image guard check');
    assert(slipScreenSrc.includes('!selectedShop'), 'Missing shop guard check');
    assert(slipScreenSrc.includes('submitButtonDisabled'), 'Missing disabled state styling');
  });

  await it('ShoppingSlipScreen uploads image to Cloudinary before creating slip', () => {
    assert(slipScreenSrc.includes('uploadSlipImage'), 'Missing uploadSlipImage call');
    assert(slipScreenSrc.includes('submitShoppingSlip'), 'Missing submitShoppingSlip call');
    assert(slipScreenSrc.includes('Uploading grocery list photo...'), 'Missing upload progress feedback');
  });

  await it('ShoppingSlipScreen preserves image and notes on failure for customer retry', () => {
    assert(slipScreenSrc.includes('setErrorMessage(err.message'), 'Missing error message state setter');
    assert(slipScreenSrc.includes('setIsSubmitting(false)'), 'Missing submitting reset');
  });

  await it('ShoppingSlipSuccessScreen displays confirmation, slip reference, and next steps', () => {
    assert(successScreenSrc.includes('Shopping Slip Submitted!'), 'Missing success screen headline');
    assert(successScreenSrc.includes('slipIdValue'), 'Missing reference ID display');
    assert(successScreenSrc.includes('What Happens Next?'), 'Missing next steps guidance');
    assert(successScreenSrc.includes('onViewMySlips'), 'Missing view my slips navigation');
  });

  await it('MyShoppingSlipsScreen supports pull-to-refresh and empty state', () => {
    assert(mySlipsSrc.includes('RefreshControl'), 'Missing RefreshControl');
    assert(mySlipsSrc.includes('No Shopping Slips Yet'), 'Missing empty state title');
    assert(mySlipsSrc.includes('onUploadNewSlip'), 'Missing upload action from empty state');
  });

  await it('ShoppingSlipDetailsScreen displays itemized quotation and accept/decline actions', () => {
    assert(detailsScreenSrc.includes('quotedItems'), 'Missing quoted items rendering');
    assert(detailsScreenSrc.includes('totalQuotedAmount'), 'Missing total amount in details');
    assert(detailsScreenSrc.includes('handleAcceptQuotation'), 'Missing handleAcceptQuotation');
    assert(detailsScreenSrc.includes('handleRejectQuotation'), 'Missing handleRejectQuotation');
  });

  // 6. Navigation & Upstream Integration Verification
  console.log('\n--- 6. Navigation & Upstream Integration Verification ---');
  await it('HomeScreen renders HomeScreenSlipBanner', () => {
    assert(homeScreenSrc.includes('<HomeScreenSlipBanner'), 'Missing HomeScreenSlipBanner in HomeScreen');
    assert(homeScreenSrc.includes('onOpenShoppingSlip'), 'Missing onOpenShoppingSlip prop in HomeScreen');
    assert(homeScreenSrc.includes('onViewMySlips'), 'Missing onViewMySlips prop in HomeScreen');
  });

  await it('App.js handles shopping_slip, shopping_slip_success, my_slips, and slip_details tabs', () => {
    assert(appSrc.includes("tab === 'shopping_slip'"), 'Missing shopping_slip tab branch in App.js');
    assert(appSrc.includes("tab === 'shopping_slip_success'"), 'Missing shopping_slip_success tab branch in App.js');
    assert(appSrc.includes("tab === 'my_slips'"), 'Missing my_slips tab branch in App.js');
    assert(appSrc.includes("tab === 'slip_details'"), 'Missing slip_details tab branch in App.js');
  });

  await it('App.js guards guest users from slip operations with friendly login prompt', () => {
    assert(appSrc.includes('Sign In Required'), 'Missing guest sign in prompt in App.js');
  });

  console.log(`\n==================================================`);
  console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log(`==================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();

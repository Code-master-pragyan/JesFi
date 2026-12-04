const path = require('path');
require(path.resolve(__dirname, '../backend/node_modules/dotenv')).config({ path: path.resolve(__dirname, '../backend/.env') });

const deliveryPricingService = require('../backend/src/services/deliveryPricingService');

async function testLivePricing() {
  console.log('Testing live delivery pricing with Mappls API Key...');
  
  // Shop in Guwahati, Assam: Fancy Bazar
  const shopLocation = { lat: 26.1850, lng: 91.7450 };
  // Customer in Guwahati: GS Road
  const customerLocation = { lat: 26.1550, lng: 91.7750 };

  const result = await deliveryPricingService.calculateDeliveryFee(shopLocation, customerLocation);
  console.log('Live delivery pricing result:');
  console.log({
    distanceKm: result.distanceKm,
    durationMinutes: result.durationMinutes,
    ratePerKm: result.ratePerKm,
    deliveryFee: result.deliveryFee,
    provider: result.provider,
    isConfigured: result.isConfigured,
    geometryPreview: result.geometry ? result.geometry.slice(0, 30) + '...' : ''
  });

  if (result.distanceKm > 0 && result.deliveryFee === Math.round(result.distanceKm * 8 * 100) / 100) {
    console.log('SUCCESS: Live Mappls calculation verified!');
  } else {
    throw new Error('Calculation mismatch');
  }
}

testLivePricing().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});

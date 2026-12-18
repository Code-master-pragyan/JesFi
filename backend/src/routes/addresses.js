const router = require('express').Router();
const { auth, allow } = require('../middleware');
const User = require('../models/User');

router.use(auth, allow('customer'));

function validAddress(body) {
  return body && typeof body.label === 'string' && body.label.trim() &&
    typeof body.address === 'string' && body.address.trim() &&
    Number.isFinite(body.lat) && Number.isFinite(body.lng) &&
    Math.abs(body.lat) <= 90 && Math.abs(body.lng) <= 180;
}

router.get('/', async (req,res) => {
  const user = await User.findById(req.user._id).select('addresses');
  res.json(user.addresses);
});

router.post('/', async (req,res) => {
  if (!validAddress(req.body)) return res.status(400).json({message:'Label, full address and valid map coordinates are required'});
  const user = await User.findById(req.user._id);
  const cleanLabel = req.body.label.trim();
  const cleanAddress = req.body.address.trim();
  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  const isCurrentLoc = cleanLabel.toLowerCase() === 'current location';

  // Prevent duplicate "Current Location" entries or identical label+coords duplicates
  const existing = user.addresses.find((a) => {
    const sameLabel = String(a.label || '').trim().toLowerCase() === cleanLabel.toLowerCase();
    if (isCurrentLoc && sameLabel) return true;
    const sameCoords = Math.abs(Number(a.lat) - lat) < 0.0005 && Math.abs(Number(a.lng) - lng) < 0.0005;
    return sameLabel && sameCoords;
  });

  const makeDefault = Boolean(req.body.isDefault) || user.addresses.length === 0;
  if (makeDefault) user.addresses.forEach(a => { a.isDefault = false; });

  if (existing) {
    existing.label = cleanLabel;
    existing.address = cleanAddress;
    existing.lat = lat;
    existing.lng = lng;
    if (req.body.isDefault !== undefined || makeDefault) {
      existing.isDefault = makeDefault || existing.isDefault;
    }
    await user.save();
    return res.status(200).json(existing);
  }

  user.addresses.push({
    label: cleanLabel,
    address: cleanAddress,
    lat, lng,
    isDefault: makeDefault
  });
  await user.save();
  res.status(201).json(user.addresses[user.addresses.length - 1]);
});

router.patch('/:id', async (req,res) => {
  if (!validAddress(req.body)) return res.status(400).json({message:'Label, full address and valid map coordinates are required'});
  const user = await User.findById(req.user._id);
  const address = user.addresses.id(req.params.id);
  if (!address) return res.status(404).json({message:'Address not found'});
  if (req.body.isDefault) user.addresses.forEach(a => { a.isDefault = false; });
  address.label = req.body.label.trim();
  address.address = req.body.address.trim();
  address.lat = req.body.lat; address.lng = req.body.lng;
  if (req.body.isDefault !== undefined) address.isDefault = Boolean(req.body.isDefault);
  await user.save();
  res.json(address);
});

router.patch('/:id/default', async (req,res) => {
  const user = await User.findById(req.user._id);
  const address = user.addresses.id(req.params.id);
  if (!address) return res.status(404).json({message:'Address not found'});
  user.addresses.forEach(a => { a.isDefault = a._id.equals(address._id); });
  await user.save();
  res.json(address);
});

router.delete('/:id', async (req,res) => {
  const user = await User.findById(req.user._id);
  const address = user.addresses.id(req.params.id);
  if (!address) return res.status(404).json({message:'Address not found'});
  const wasDefault = address.isDefault;
  address.deleteOne();
  if (wasDefault && user.addresses.length) user.addresses[0].isDefault = true;
  await user.save();
  res.json({message:'Address deleted'});
});
module.exports = router;

const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { auth } = require('../middleware');
const tokenFor = user => jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
router.post('/register', async (req,res) => {
  try {
    const { name, email, phone, password } = req.body;
    if (!name || !email || !password || password.length < 8) return res.status(400).json({message:'Name, email and password (8+ characters) are required'});
    const exists = await User.findOne({ email: String(email).toLowerCase() });
    if (exists) return res.status(409).json({message:'Email already registered'});
    const user = await User.create({ name, email, phone, passwordHash: await bcrypt.hash(password,12), role:'customer' });
    res.status(201).json({ token: tokenFor(user), user: {id:user.id,name:user.name,email:user.email,role:user.role} });
  } catch(e) { res.status(400).json({message:'Could not register account'}); }
});
router.post('/login', async (req,res) => {
  const user = await User.findOne({email:String(req.body.email||'').toLowerCase()}).select('+passwordHash');
  if (!user || !user.isActive || !(await bcrypt.compare(req.body.password||'',user.passwordHash))) return res.status(401).json({message:'Incorrect email or password'});
  res.json({token:tokenFor(user),user:{id:user.id,name:user.name,email:user.email,role:user.role}});
});
router.get('/me',auth,(req,res)=>res.json({id:req.user.id,name:req.user.name,email:req.user.email,role:req.user.role}));
router.get('/riders', require('../middleware').auth, require('../middleware').allow('admin'), async (_req,res)=>{ const riders=await User.find({role:'rider',isActive:true}).select('name email phone'); res.json(riders); });
module.exports = router;

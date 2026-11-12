const router = require('express').Router();
const Product = require('../models/Product');
const { auth, allow } = require('../middleware');

router.get('/categories', async (_req, res) => {
  const categories = await Product.distinct('category', {
    isAvailable: true, stock: { $gt: 0 }
  });
  res.json(['All', ...categories.filter(Boolean).sort((a,b)=>a.localeCompare(b))]);
});

router.get('/', async (req,res) => {
  const filter = { isAvailable: true, stock: { $gt: 0 } };
  const search = String(req.query.search || '').trim();
  const category = String(req.query.category || '').trim();
  if (search) {
    const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { description: { $regex: safe, $options: 'i' } },
      { category: { $regex: safe, $options: 'i' } }
    ];
  }
  if (category && category !== 'All') filter.category = category;
  res.json(await Product.find(filter).sort({name:1}));
});

router.post('/',auth,allow('admin'),async(req,res)=>{
  try { res.status(201).json(await Product.create(req.body)); }
  catch(e) { res.status(400).json({message:e.message}); }
});
router.patch('/:id',auth,allow('admin'),async(req,res)=>{
  try {
    const p=await Product.findByIdAndUpdate(req.params.id,req.body,{new:true,runValidators:true});
    if(!p)return res.status(404).json({message:'Product not found'});
    res.json(p);
  } catch(e) { res.status(400).json({message:e.message}); }
});
router.delete('/:id',auth,allow('admin'),async(req,res)=>{
  const p=await Product.findByIdAndDelete(req.params.id);
  if(!p)return res.status(404).json({message:'Product not found'});
  res.json({message:'Deleted'});
});
module.exports = router;

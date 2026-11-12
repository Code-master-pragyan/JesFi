const router = require('express').Router();
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const User = require('../models/User');
const { auth, allow } = require('../middleware');
const io = () => require('../socket').getIO();
router.post('/',auth,allow('customer'),async(req,res)=>{
  const {items,customerName,phone,address,instructions,deliveryLocation}=req.body;
  if(!Array.isArray(items)||!items.length||!customerName||!phone||!address||!deliveryLocation||!Number.isFinite(deliveryLocation.lat)||!Number.isFinite(deliveryLocation.lng)||Math.abs(deliveryLocation.lat)>90||Math.abs(deliveryLocation.lng)>180)return res.status(400).json({message:'Cart, name, phone, address and valid map coordinates are required'});
  const session=await mongoose.startSession();
  try {
    let created;
    await session.withTransaction(async()=>{
      let subtotal=0,lines=[];
      for(const row of items){
        const p=await Product.findOne({_id:row.productId,isAvailable:true,stock:{$gte:Number(row.quantity)}}).session(session);
        const qty=Number(row.quantity);
        if(!p||!Number.isInteger(qty)||qty<1)throw new Error('An item is unavailable or stock is insufficient');
        p.stock-=qty; await p.save({session});
        subtotal+=p.price*qty; lines.push({product:p._id,name:p.name,price:p.price,quantity:qty,image:p.image});
      }
      const deliveryFee=subtotal>=799?0:35;
      [created]=await Order.create([{customer:req.user._id,customerName,phone,address,deliveryLocation,instructions,items:lines,subtotal,deliveryFee,totalAmount:subtotal+deliveryFee,status:'placed',statusHistory:[{status:'placed'}]}],{session});
    });
    io().emit('orders:changed',{orderId:created.id});
    res.status(201).json(created);
  } catch(e){res.status(400).json({message:e.message||'Could not place order'});}
  finally{await session.endSession();}
});
router.get('/mine',auth,allow('customer'),async(req,res)=>res.json(await Order.find({customer:req.user._id}).sort({createdAt:-1}).populate('rider','name phone')));
router.get('/',auth,allow('admin','rider'),async(req,res)=>{
  const filter=req.user.role==='rider'?{rider:req.user._id,status:{$nin:['delivered','cancelled']}}:{};
  res.json(await Order.find(filter).sort({createdAt:-1}).populate('customer','name email').populate('rider','name phone'));
});
router.get('/:id',auth,async(req,res)=>{
  const o=await Order.findById(req.params.id).populate('rider','name phone');
  if(!o)return res.status(404).json({message:'Order not found'});
  if(req.user.role==='customer'&&!o.customer.equals(req.user._id))return res.status(403).json({message:'Not your order'});
  if(req.user.role==='rider'&&(!o.rider||!o.rider.equals(req.user._id)))return res.status(403).json({message:'Not assigned to you'});
  res.json(o);
});
router.patch('/:id/status',auth,allow('admin','rider'),async(req,res)=>{
  const allowed=['confirmed','assigned','accepted','out_for_delivery','delivered','cancelled'];
  if(!allowed.includes(req.body.status))return res.status(400).json({message:'Invalid status'});
  const o=await Order.findById(req.params.id);if(!o)return res.status(404).json({message:'Order not found'});
  if(req.user.role==='rider'&&(!o.rider||!o.rider.equals(req.user._id)))return res.status(403).json({message:'Not assigned to you'});
  o.status=req.body.status;o.statusHistory.push({status:o.status});
  if(req.body.riderId&&req.user.role==='admin'){
    const rider=await User.findOne({_id:req.body.riderId,role:'rider',isActive:true});
    if(!rider)return res.status(400).json({message:'Valid delivery partner required'});
    o.rider=rider._id;o.status='assigned';o.statusHistory.push({status:'assigned'});
  }
  await o.save();io().to(`order:${o.id}`).emit('order:updated',o);io().emit('orders:changed',{orderId:o.id});res.json(o);
});
router.patch('/:id/location',auth,allow('rider'),async(req,res)=>{
  const {lat,lng}=req.body;if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return res.status(400).json({message:'Valid coordinates required'});
  const o=await Order.findOne({_id:req.params.id,rider:req.user._id,status:'out_for_delivery'});
  if(!o)return res.status(404).json({message:'Active assigned delivery not found'});
  o.riderLocation={lat,lng,updatedAt:new Date()};await o.save();
  io().to(`order:${o.id}`).emit('rider:location',o.riderLocation);res.json({message:'Location updated'});
});
module.exports=router;

let ioInstance;
function init(server,origin){
  const {Server}=require('socket.io');
  ioInstance=new Server(server,{cors:{origin:origin==='*'?'*':origin,methods:['GET','POST']}});
  ioInstance.on('connection',socket=>{
    socket.on('order:watch',async({orderId,token})=>{
      try{
        const jwt=require('jsonwebtoken'),User=require('./models/User'),Order=require('./models/Order');
        const p=jwt.verify(token,process.env.JWT_SECRET),u=await User.findById(p.sub),o=await Order.findById(orderId);
        if(!u||!o)return;
        const permitted = (u.role === 'super_admin') || 
          (u.role === 'shop_manager' && o.shop && u.shop && o.shop.equals(u.shop)) || 
          (u.role === 'customer' && o.customer.equals(u._id)) || 
          (u.role === 'rider' && o.rider && o.rider.equals(u._id));
        if(permitted)socket.join(`order:${orderId}`);
      }catch{}
    });
  });
  return ioInstance;
}
function getIO(){if(!ioInstance)throw new Error('Socket not initialized');return ioInstance;}
module.exports={init,getIO};

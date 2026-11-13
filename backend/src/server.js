require('dotenv').config();
const path=require('path'),http=require('http'),express=require('express'),mongoose=require('mongoose'),helmet=require('helmet'),cors=require('cors'),rateLimit=require('express-rate-limit');
const app=express(),server=http.createServer(app);
if(!process.env.MONGODB_URI||!process.env.JWT_SECRET){console.error('Missing MONGODB_URI or JWT_SECRET in .env');process.exit(1);}
app.use(helmet({contentSecurityPolicy:false}));
app.use(cors({origin:process.env.CLIENT_ORIGIN||'http://localhost:5000'}));
app.use(express.json({limit:'1mb'}));
app.use('/api',rateLimit({windowMs:15*60*1000,max:300,standardHeaders:true,legacyHeaders:false}));
app.use('/api/auth',require('./routes/auth'));
app.use('/api/products',require('./routes/products'));
app.use('/api/addresses',require('./routes/addresses'));
app.use('/api/orders',require('./routes/orders'));
app.use('/api/slips',require('./routes/slips'));
app.use('/api/uploads',require('./routes/uploads'));
app.get('/api/health',(_req,res)=>res.json({ok:true,service:'JesFi API'}));
app.get('/',(_req,res)=>res.json({ok:true,service:'JesFi Hyperlocal API Server',docs:'/api/health'}));
const PORT=process.env.PORT||5000;
(async()=>{try{await mongoose.connect(process.env.MONGODB_URI);require('./socket').init(server,process.env.CLIENT_ORIGIN||'http://localhost:5000');server.listen(PORT,()=>console.log(`JesFi running at http://localhost:${PORT}`));}catch(e){console.error('Startup failed:',e.message);process.exit(1);}})();

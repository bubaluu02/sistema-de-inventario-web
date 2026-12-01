// BarberShop Pro - servidor local (Node.js 22.13+ y SQLite integrado, sin npm install)
let DatabaseSync;try{({DatabaseSync}=require('node:sqlite'))}catch(e){console.error('\n[ERROR] Necesitas Node.js 22.13 o superior (https://nodejs.org, version LTS).\n');process.exit(1)}
const http=require('http'),fs=require('fs'),path=require('path'),os=require('os');
const PORT=+process.env.PORT||3000,DIR=path.join(__dirname,'data'),FILE=path.join(DIR,'barberia.db');
fs.mkdirSync(path.join(DIR,'backups'),{recursive:true});
const db=new DatabaseSync(FILE);db.exec('PRAGMA foreign_keys=OFF');
db.exec(`CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY AUTOINCREMENT,sku TEXT UNIQUE NOT NULL,name TEXT NOT NULL,brand TEXT DEFAULT '',category TEXT NOT NULL,cost_price REAL NOT NULL,sale_price REAL NOT NULL,stock INTEGER NOT NULL DEFAULT 0,min_stock INTEGER NOT NULL DEFAULT 5,is_active INTEGER NOT NULL DEFAULT 1,created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY AUTOINCREMENT,sale_date DATETIME DEFAULT CURRENT_TIMESTAMP,total_revenue REAL NOT NULL,total_cost REAL NOT NULL,total_profit REAL NOT NULL,discount REAL DEFAULT 0.0,payment_method TEXT DEFAULT 'Efectivo',notes TEXT);
CREATE TABLE IF NOT EXISTS sale_items(id INTEGER PRIMARY KEY AUTOINCREMENT,sale_id INTEGER NOT NULL,product_id INTEGER NOT NULL,quantity INTEGER NOT NULL,unit_cost REAL NOT NULL,unit_price REAL NOT NULL,subtotal REAL NOT NULL,profit REAL NOT NULL);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);`);
for(const a of ['ALTER TABLE products ADD COLUMN is_service INTEGER DEFAULT 0','ALTER TABLE sales ADD COLUMN cash REAL DEFAULT 0','ALTER TABLE sale_items ADD COLUMN name TEXT'])try{db.exec(a)}catch(e){}
const kv=()=>Object.fromEntries(db.prepare('SELECT k,v FROM settings').all().map(r=>[r.k,JSON.parse(r.v)]));
const one=(sql)=>db.prepare(sql).get();
function getState(){const s=kv(),items={};
for(const i of db.prepare('SELECT si.sale_id,si.product_id id,COALESCE(si.name,p.name,\'?\') n,si.quantity q,si.unit_cost c,si.unit_price p FROM sale_items si LEFT JOIN products p ON p.id=si.product_id ORDER BY si.id').all())(items[i.sale_id]||=[]).push({id:i.id,n:i.n,q:i.q,c:i.c,p:i.p});
const products=db.prepare('SELECT id,sku,name,brand,category cat,cost_price cost,sale_price price,stock,min_stock min,is_service svc FROM products WHERE is_active=1 ORDER BY id').all().map(p=>({...p,svc:!!p.svc}));
const sales=db.prepare('SELECT id,sale_date date,payment_method pay,discount disc,cash FROM sales ORDER BY id').all().map(x=>({...x,items:items[x.id]||[]}));
const mp=one('SELECT COALESCE(MAX(id),0)+1 n FROM products').n,ms=one('SELECT COALESCE(MAX(id),0)+1 n FROM sales').n;
return{rev:s.rev||0,state:{rate:s.rate||24.75,shop:s.shop||'BARBERIA PRO',lastBk:null,np:Math.max(s.np||1,mp),ns:Math.max(s.ns||1,ms),products,sales}}}
function backup(){const f=path.join(DIR,'backups','barberia_'+new Date().toLocaleDateString('sv')+'.db');if(!fs.existsSync(f))fs.copyFileSync(FILE,f)}
function putState(rev,S){const cur=kv().rev||0;if(rev!==cur)return{conflict:true};
backup();db.exec('BEGIN');try{db.exec('DELETE FROM sale_items;DELETE FROM sales;DELETE FROM products');
const ip=db.prepare('INSERT INTO products(id,sku,name,brand,category,cost_price,sale_price,stock,min_stock,is_active,is_service)VALUES(?,?,?,?,?,?,?,?,?,1,?)');
for(const p of S.products)ip.run(p.id,String(p.sku),String(p.name),String(p.brand||''),String(p.cat),+p.cost||0,+p.price||0,Math.trunc(p.stock)||0,Math.trunc(p.min)||0,p.svc?1:0);
const is=db.prepare('INSERT INTO sales(id,sale_date,total_revenue,total_cost,total_profit,discount,payment_method,notes,cash)VALUES(?,?,?,?,?,?,?,?,?)'),ii=db.prepare('INSERT INTO sale_items(sale_id,product_id,quantity,unit_cost,unit_price,subtotal,profit,name)VALUES(?,?,?,?,?,?,?,?)');
for(const s of S.sales){const rv=s.items.reduce((a,i)=>a+i.q*i.p,0)-(s.disc||0),co=s.items.reduce((a,i)=>a+i.q*i.c,0);is.run(s.id,s.date,rv,co,rv-co,s.disc||0,s.pay,'Venta en mostrador',s.cash||0);
for(const i of s.items)ii.run(s.id,i.id||0,i.q,i.c,i.p,i.q*i.p,i.q*(i.p-i.c),i.n)}
const st=db.prepare('INSERT OR REPLACE INTO settings(k,v)VALUES(?,?)');for(const k of['rate','shop','np','ns'])st.run(k,JSON.stringify(S[k]));st.run('rev',JSON.stringify(cur+1));db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
return{rev:cur+1}}
const crypto=require('crypto'),PINF=path.join(DIR,'pin.txt'),SECF=path.join(DIR,'secret.key'),fails={};
if(!fs.existsSync(SECF))fs.writeFileSync(SECF,crypto.randomBytes(32).toString('hex'));
if(!fs.existsSync(PINF)&&process.env.PIN===undefined)fs.writeFileSync(PINF,String(crypto.randomInt(100000,999999)));
const getPin=()=>(process.env.PIN??fs.readFileSync(PINF,'utf8')).trim(),tokenFor=p=>crypto.createHmac('sha256',fs.readFileSync(SECF,'utf8').trim()).update('sid:'+p).digest('hex');
const authed=req=>{const p=getPin();if(!p)return true;const m=/(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie||'');return !!m&&crypto.timingSafeEqual(Buffer.from(m[1]),Buffer.from(tokenFor(p)))};
const send=(r,c,o,t='application/json')=>{r.writeHead(c,{'Content-Type':t+'; charset=utf-8','Cache-Control':'no-store'});r.end(typeof o=='string'?o:JSON.stringify(o))};
http.createServer((req,res)=>{try{
if(req.url=='/api/login'&&req.method=='POST'){const f=fails[req.socket.remoteAddress]||={n:0,t:0};if(f.n>=5&&Date.now()-f.t>=60000)f.n=0;
if(f.n>=5)return send(res,429,{error:'Demasiados intentos. Espera 1 minuto.'});
let b='';req.on('data',c=>{if(b.length<1000)b+=c});req.on('end',()=>{let pin='';try{pin=String(JSON.parse(b).pin||'').trim()}catch(e){}const real=getPin();
if(real&&pin===real){f.n=0;res.setHeader('Set-Cookie','sid='+tokenFor(real)+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000');return send(res,200,{ok:true})}
f.n++;f.t=Date.now();send(res,401,{error:'PIN incorrecto'})});return}
if(req.url=='/api/logout'&&req.method=='POST'){res.setHeader('Set-Cookie','sid=; Path=/; Max-Age=0');return send(res,200,{ok:true})}
if(req.url.startsWith('/api/')&&!authed(req))return send(res,401,{error:'auth'});
if(req.url=='/api/state'&&req.method=='GET')return send(res,200,getState());
if(req.url=='/api/rev')return send(res,200,{rev:kv().rev||0});
if(req.url=='/api/state'&&req.method=='PUT'){let b='';req.on('data',c=>{b+=c;if(b.length>2e7)req.destroy()});req.on('end',()=>{try{const{rev,state}=JSON.parse(b);if(!Array.isArray(state?.products)||!Array.isArray(state?.sales))return send(res,400,{error:'datos invalidos'});
const r=putState(rev,state);r.conflict?send(res,409,getState()):send(res,200,r)}catch(e){console.error(e);send(res,500,{error:String(e.message)})}});return}
if(req.url=='/'||req.url.startsWith('/?'))return send(res,200,fs.readFileSync(path.join(__dirname,'public','index.html'),'utf8'),'text/html');
send(res,404,{error:'no encontrado'})}catch(e){console.error(e);send(res,500,{error:String(e.message)})}}).listen(PORT,'0.0.0.0',()=>{
console.log('\n  BarberShop Pro en marcha\n  En esta PC:   http://localhost:'+PORT);
for(const l of Object.values(os.networkInterfaces()).flat())if(l.family=='IPv4'&&!l.internal)console.log('  Otros equipos (misma red/WiFi): http://'+l.address+':'+PORT);
console.log('  PIN de acceso: '+(getPin()||'(sin PIN)')+'   (se cambia en data/pin.txt; vacio = sin PIN)');
console.log('\n  No cierres esta ventana mientras uses el sistema.\n')});

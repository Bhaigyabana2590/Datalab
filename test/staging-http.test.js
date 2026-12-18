'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{Readable}=require('node:stream');
test('staging HTTP login uses persisted credential, bounded rate keys, secure session, origin checks and nonce CSP',async()=>{
 const origin='https://test.vercel.app',id='admin@example.test',password='Synthetic-password-12345',old='Synthetic-bootstrap-45678',salt=crypto.randomBytes(16),hash='scrypt:'+salt.toString('hex')+':'+crypto.scryptSync(password,salt,64).toString('hex');
 Object.assign(process.env,{DATALAB_VERCEL_PREVIEW:'1',DATALAB_USERNAME:id,DATALAB_ADMIN_PASSWORD:old,DATALAB_DATA_KEY:'11'.repeat(32),DATALAB_ORIGIN:origin,DATALAB_STORAGE:'supabase'});
 const account={id,name:'Synthetic admin',role:'admin',active:1,password_hash:hash},sessions=new Map(),limits=[];
 const fakeStore={seed:async()=>{},initializeAdminHash:async()=>{},user:async name=>name===id?account:null,login:async()=>{}};
 const fakeAuth={get:async t=>sessions.get(t)||null,create:async(t,name)=>sessions.set(t,{account_id:name}),remove:async t=>sessions.delete(t),revoke:async()=>{},limit:async(k,n)=>{assert.ok(k.length<=100&&n<=200);limits.push(k);return true;},reset:async()=>{}};
 for(const [path,exports] of [['../storage-backend',fakeStore],['../staging-auth',fakeAuth]]){const file=require.resolve(path);require.cache[file]={id:file,filename:file,loaded:true,exports};}
 const handler=require('../app');
 const request=(method,url,headers={},data)=>new Promise((resolve,reject)=>{
  const req=Readable.from(data?[Buffer.from(data)]:[]);Object.assign(req,{method,url,headers,socket:{remoteAddress:'127.0.0.1'}});
  const out={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},writeHead(status,h={}){this.statusCode=status;for(const [k,v] of Object.entries(h))this.setHeader(k,v);},end(body){resolve({status:this.statusCode,headers:this.headers,body:String(body||'')});}};
  handler(req,out).catch(reject);
 });
 const post=(pass,from=origin)=>request('POST','/login',{'content-type':'application/x-www-form-urlencoded',origin:from,'x-vercel-forwarded-for':'198.51.100.10'},new URLSearchParams({username:id,password:pass}).toString());
 assert.equal((await request('GET','/healthz')).status,200);
 assert.equal((await post(password,'https://untrusted.example')).status,403);
 assert.equal((await post(old)).status,401);
 const login=await post(password);assert.equal(login.status,303);assert.ok(limits.some(k=>k.startsWith('source-account:')));assert.ok(!limits.includes('global'));
 const cookie=login.headers['set-cookie'][0];assert.match(cookie,/HttpOnly; SameSite=Strict/);assert.match(cookie,/; Secure/);
 const protectedPage=await request('GET','/dashboard',{cookie:cookie.split(';')[0]});assert.equal(protectedPage.status,200);
 const nonce=protectedPage.headers['content-security-policy'].match(/'nonce-([^']+)'/)[1];assert.ok(protectedPage.body.includes('<script nonce="'+nonce+'"'));assert.doesNotMatch(protectedPage.headers['content-security-policy'],/script-src [^;]*unsafe-inline/);
 assert.equal((await request('GET','/dashboard')).status,303);
 assert.equal((await request('GET','/api/workspaces',{cookie:cookie.split(';')[0]})).status,409);
 assert.equal((await request('POST','/logout',{origin,cookie:cookie.split(';')[0]})).status,303);assert.equal(sessions.size,0);
});

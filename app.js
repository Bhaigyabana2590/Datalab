'use strict';
const http=require('node:http'), fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'), net=require('node:net');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const config=require('./config');
config.load();
const previewBanner='<div role="status" style="padding:12px;text-align:center;background:#fff1dc;color:#75451d;font-size:14px">STAGING — synthetic data only. Saved work and login sessions use a separate test database. Real email is disabled.</div>';
const previewPage=s=>process.env.DATALAB_VERCEL_PREVIEW==='1'?s.replace(/<body([^>]*)>/i,(_,attrs)=>'<body'+attrs+'>'+previewBanner):s;
const home=previewPage(read('home.html')), login=previewPage(read('login.html')), workspace=previewPage(read('private/index.html'));
const username=(process.env.DATALAB_USERNAME||'').trim().toLowerCase();
let hash=process.env.DATALAB_PASSWORD_HASH||'';
// Convenient hosting-panel alternative. Existing hash always takes precedence.
if(!hash&&process.env.DATALAB_ADMIN_PASSWORD){
 const password=process.env.DATALAB_ADMIN_PASSWORD;
 if(password.length<12||password.length>256){console.error('DATALAB_ADMIN_PASSWORD must contain 12–256 characters.');process.exit(1);}
 const salt=crypto.randomBytes(16);hash=`scrypt:${salt.toString('hex')}:${crypto.scryptSync(password,salt,64).toString('hex')}`;
 delete process.env.DATALAB_ADMIN_PASSWORD;
}
const parts=hash.split(':');
if(!username.trim()||username.length>254||parts.length!==3||parts[0]!=='scrypt'||!/^[a-f0-9]{32}$/i.test(parts[1])||!/^[a-f0-9]{128}$/i.test(parts[2])){console.error('Administrator setup required. Run npm run setup -- admin@example.com (local) or configure DATALAB_USERNAME and DATALAB_PASSWORD_HASH / DATALAB_ADMIN_PASSWORD in your hosting panel. See LOCAL_SQLITE_SETUP.md.');process.exit(1);}
const insecure=process.env.DATALAB_LOCAL_HTTP==='1';
const cookieName=insecure?'datalab_local_session':'__Host-datalab_session';
const port=process.env.PORT||3000;
const origin=process.env.DATALAB_ORIGIN||(insecure?`http://localhost:${port}`:'https://infinitydatalab.com');
const origins=new Set();
for(const entry of [origin,...(process.env.DATALAB_EXTRA_ORIGINS||'').split(',').filter(Boolean)]){
 const u=new URL(entry.trim());
 if(u.username||u.password||u.pathname!=='/'||u.search||u.hash||(!insecure&&u.protocol!=='https:')||(insecure&&(u.protocol!=='http:'||!['localhost','127.0.0.1'].includes(u.hostname))))throw Error('Invalid DATALAB_ORIGIN / DATALAB_EXTRA_ORIGINS. Use exact HTTPS origins in production.');
 origins.add(u.origin);
}
if(insecure){const u=new URL(origin);origins.add(`http://127.0.0.1:${u.port||80}`);origins.add(`http://localhost:${u.port||80}`);}
// Email verification supports registration and optional passwordless sign-in.
const rawOtpEmails=process.env.DATALAB_OTP_EMAILS||'';
const mailKey=(process.env.RESEND_API_KEY||'').trim(), mailFrom=(process.env.DATALAB_OTP_FROM||'').trim();
const validEmail=v=>v.length<=254&&/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(v);
const allowedEmails=new Set(rawOtpEmails.split(',').map(v=>v.trim().toLowerCase()).filter(Boolean));
const otpEnabled=false; // Persistent OTP challenges are not yet implemented for staging.
if(allowedEmails.size>100||[...allowedEmails].some(v=>!validEmail(v))){console.error('Invalid DATALAB_OTP_EMAILS. See LOCAL_SQLITE_SETUP.md.');process.exit(1);}
if(!otpEnabled){const missing=[!mailKey?'RESEND_API_KEY':'',!mailFrom||/[\r\n]/.test(mailFrom)?'DATALAB_OTP_FROM':''].filter(Boolean);console.warn('Email verification disabled: check '+missing.join(', ')+'. Password login and administrator-created accounts remain available.');delete process.env.RESEND_API_KEY;delete process.env.DATALAB_OTP_FROM;}
const store=require('./storage-backend'), workspaceApi=require('./workspace-api'), portal=previewPage(read('portal.html'));
const stagingAuth=require('./staging-auth');
async function initialize(){await store.seed(username,process.env.DATALAB_ADMIN_NAME||username,'admin',hash);if((await store.user(username))?.role!=='admin')throw Error('Configured administrator must be an admin account.');await store.initializeAdminHash(username,hash);for(const address of allowedEmails)await store.seed(address,address,'reviewer');}
async function isAuthorizedEmail(address){return !!(validEmail(address)&&(await store.user(address))?.active);}
async function accountFor(req){const token=await session(req);const info=token&&await stagingAuth.get(token);if(!info)return null;const account=await store.user(info.account_id);return account?.active?account:null;}
function accountScope(account){return crypto.createHmac('sha256',Buffer.from(process.env.DATALAB_DATA_KEY,'hex')).update('browser-scope:'+account.id).digest('hex');}
function personalPage(html,account){return html.replaceAll('__DATALAB_ACCOUNT_SCOPE__',accountScope(account));}
async function revoke(id){await stagingAuth.revoke(id);}
const otpCookie=insecure?'datalab_local_otp':'__Host-datalab_otp';
const otpSecret=crypto.randomBytes(32), otpTtl=5*60000, resendDelay=60000;
const challenges=new Map(), latestChallenge=new Map(), otpLimits=new Map();
const sessions=new Map(), failures=new Map();let totalAttempts=[];const ttl=8*60*60*1000;
async function session(req){const token=cookieValue(req,cookieName);if(!/^[a-f0-9]{64}$/.test(token))return null;const info=await stagingAuth.get(token);if(!info||!(await store.user(info.account_id))?.active)return null;return token;}
function cookie(token,maxAge,name=cookieName){return `${name}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${insecure?'':'; Secure'}`;}
function cookieValue(req,name){return (req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';}
function otpDigest(token,code){return crypto.createHmac('sha256',otpSecret).update(token+':'+code).digest();}
function removeChallenge(token){const c=challenges.get(token);if(c&&latestChallenge.get(c.email)===token)latestChallenge.delete(c.email);challenges.delete(token);}
function clearChallenge(req){removeChallenge(cookieValue(req,otpCookie));}
// All limits are bounded, process-local and independent of browser cookies.
function useLimit(key,max,windowMs){const now=Date.now();let v=otpLimits.get(key);if(!v||v.until<=now){if(otpLimits.size>=10000)return false;v={count:0,until:now+windowMs};otpLimits.set(key,v);}if(v.count>=max)return false;v.count++;return true;}
async function deliverOtp(email,code,token,purpose='sign-in'){const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+mailKey,'Content-Type':'application/json','Idempotency-Key':'datalab-otp/'+token},body:JSON.stringify({from:mailFrom,to:[email],subject:'Your Infinity DataLab '+purpose+' code',text:`Your Infinity DataLab verification code is ${code}. It expires in 5 minutes and can be used once. If you did not request this code, you can ignore this message. Never share your code.`}),signal:AbortSignal.timeout(8000)});if(!response.ok){await response.body?.cancel();throw Error('delivery');}await response.body?.cancel();}
function sweep(){const now=Date.now();for(const [k,v] of challenges)if(v.expires<=now)removeChallenge(k);for(const [k,v] of otpLimits)if(v.until<=now)otpLimits.delete(k);for(const [k,v] of sessions)if(v.expires<now)sessions.delete(k);for(const [k,v] of failures)if(v.until<now)failures.delete(k);totalAttempts=totalAttempts.filter(t=>now-t<15*60000);}
setInterval(sweep,60000).unref();
function send(req,res,status,body,type='text/html; charset=utf-8'){if(type.startsWith('text/html')){const nonce=crypto.randomBytes(18).toString('base64');res.setHeader('Content-Security-Policy',csp(nonce));body=body.replace(/<script(?=[\s>])/gi,'<script nonce="'+nonce+'"');}res.writeHead(status,{'Content-Type':type});res.end(req.method==='HEAD'?undefined:body);}
function redirect(res,to){res.writeHead(303,{Location:to});res.end();}
function loginPage(req,res,code=200,msg='',mode='password'){
 const step=mode==='verify'?'verify':mode==='email'?'email':'password';
 const form=step==='password'?`<form method="post" action="/login"><h2>Sign in with password</h2><p>Use your authorized workspace account.</p><label for="username">Username or email</label><input id="username" name="username" autocomplete="username" required maxlength="254"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256"><button type="submit" class="auth-link auth-primary">Sign in</button></form>`:step==='email'?`<form method="post" action="/otp/request"><h2>Sign in with email</h2><p>Enter an authorized email address to receive a 6-digit code.</p><label for="email">Work email</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@company.com"><button type="submit" class="auth-link auth-primary">Send verification code</button></form>`:`<form method="post" action="/otp/verify"><h2>Enter verification code</h2><p>If your email is authorized and delivery succeeds, a code will arrive shortly. It expires after 5 minutes.</p><label for="code">6-digit code</label><input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000"><button type="submit" class="auth-link auth-primary">Verify &amp; sign in</button></form><p class="otp-resend"><a href="/login?method=email">Request another code / change email</a><small>Wait at least 60 seconds before requesting another code.</small></p>`;
 const tabs=otpEnabled?`<nav class="auth-methods" aria-label="Sign-in method"><a href="/login" ${step==='password'?'aria-current="page"':''}>Password</a><a href="/login?method=email" ${step!=='password'?'aria-current="page"':''}>Email OTP</a></nav>`:'';
 const notice=msg||(!otpEnabled?'Email registration and OTP sign-in are temporarily unavailable. Contact your administrator for an account or sign in with your password.':'');
 const registration=otpEnabled?'<a href="/register">Create an account</a>':'<span>Create an account — email setup pending</span>';
 send(req,res,code,login.replace('{{METHODS}}',tabs).replace('{{MESSAGE}}',notice).replace('{{FORM}}',form).replace('{{REGISTER}}',registration));
}
async function startSession(req,res,id){if(!(await store.user(id))?.active)return loginPage(req,res,401,'Account unavailable.');const previous=await session(req);if(previous)await stagingAuth.remove(previous);const token=crypto.randomBytes(32).toString('hex');await store.login(id);await stagingAuth.create(token,id,Date.now()+ttl);res.setHeader('Set-Cookie',[cookie(token,ttl/1000),cookie('',0,otpCookie)]);return redirect(res,'/dashboard');}
function loginSource(req){const forwarded=String(req.headers['x-vercel-forwarded-for']||'').trim();const ip=process.env.DATALAB_VERCEL_PREVIEW==='1'&&net.isIP(forwarded)?forwarded:(req.socket?.remoteAddress||'unknown');return crypto.createHash('sha256').update(ip).digest('hex');}
function originOK(req){return origins.has(req.headers.origin)&&req.headers['sec-fetch-site']!=='cross-site';}
async function body(req){if(!(req.headers['content-type']||'').startsWith('application/x-www-form-urlencoded'))throw Error('format');if(Number(req.headers['content-length'])>4096)throw Error('size');if(req.body!==undefined){const raw=Buffer.isBuffer(req.body)?req.body.toString('utf8'):typeof req.body==='string'?req.body:new URLSearchParams(req.body).toString();if(Buffer.byteLength(raw)>4096)throw Error('size');return new URLSearchParams(raw);}let size=0,chunks=[];for await(const chunk of req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=b.length;if(size>4096)throw Error('size');chunks.push(b);}return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));}
const regCookie=insecure?'datalab_local_registration':'__Host-datalab_registration';
const registrations=new Map(), regByEmail=new Map();
function clearRegistration(token){const c=registrations.get(token);if(c&&regByEmail.get(c.email)===token)regByEmail.delete(c.email);registrations.delete(token);}
setInterval(()=>{for(const [t,c] of registrations)if(c.expires<=Date.now())clearRegistration(t);},60000).unref();
function registrationPage(req,res,status=200,msg='',verify=false){
 const form=verify?`<form method="post" action="/register/verify"><h2>Verify your email</h2><p>Enter the six-digit code sent to your work email. It expires in five minutes.</p><label for="code">Verification code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required><button class="auth-link auth-primary">Verify email</button></form><p><a href="/register">Start again / resend after 60 seconds</a></p>`:`<form method="post" action="/register"><h2>Create an account</h2><p>Verify your work email. An administrator must approve your account before you can sign in.</p><label for="name">Full name</label><input id="name" name="name" autocomplete="name" maxlength="120" required><label for="company">Company name</label><input id="company" name="company" autocomplete="organization" maxlength="120" required><label for="email">Work email</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required><label for="password">Password (12+ characters)</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required><label for="confirmation">Confirm password</label><input id="confirmation" name="confirmation" type="password" autocomplete="new-password" minlength="12" maxlength="256" required><button class="auth-link auth-primary">Send verification code</button></form>`;
 send(req,res,status,login.replace('{{METHODS}}','').replace('{{MESSAGE}}',msg).replace('{{FORM}}',form).replace('{{REGISTER}}','<a href="/login">Already have an account? Sign in</a>'));
}
async function register(req,res,pathname){
 if(!otpEnabled)return loginPage(req,res,503,'Registration is not available until email delivery is configured. Contact your administrator.');
 if(await session(req))return redirect(res,'/dashboard');
 if(req.method==='GET'&&pathname==='/register')return registrationPage(req,res);
 if(req.method!=='POST')return send(req,res,404,'Not found','text/plain; charset=utf-8');
 const verify=pathname==='/register/verify';if(!originOK(req))return registrationPage(req,res,403,'Request not allowed.',verify);
 const ip=req.socket.remoteAddress||'unknown';
 if(!useLimit((verify?'reg-verify:':'send-ip:')+ip,verify?35:15,900000)||!useLimit(verify?'reg-verify-global':'send-global',verify?500:200,900000))return registrationPage(req,res,429,'Too many requests. Try again later.',verify);
 let f;try{f=await body(req);}catch{return registrationPage(req,res,400,'Invalid request.',verify);}
 if(verify){const token=cookieValue(req,regCookie),c=registrations.get(token),code=(f.get('code')||'').trim();
  if(!c||!c.ready||c.expires<=Date.now()||regByEmail.get(c.email)!==token)return registrationPage(req,res,401,'Invalid or expired code.',true);
  if(!useLimit('reg-verify-email:'+c.email,15,900000))return registrationPage(req,res,429,'Too many attempts.',true);
  c.attempts++;if(!/^\d{6}$/.test(code)||!crypto.timingSafeEqual(otpDigest(token,code),c.digest)){if(c.attempts>=5)clearRegistration(token);return registrationPage(req,res,401,'Invalid or expired code.',true);}
  clearRegistration(token);try{await store.register(c.email,c.name,c.company,c.hash);}catch(e){if(e.status!==409)throw e;}
  res.setHeader('Set-Cookie',cookie('',0,regCookie));return loginPage(req,res,200,'Email verified. Your request is awaiting administrator approval.');
 }
 const email=(f.get('email')||'').trim().toLowerCase(),name=(f.get('name')||'').trim(),company=(f.get('company')||'').trim(),pass=f.get('password')||'';
 if(!validEmail(email)||!name||name.length>120||!company||company.length>120||pass.length<12||pass.length>256||pass!==f.get('confirmation'))return registrationPage(req,res,400,'Enter valid details and matching passwords of 12–256 characters.');
 const generic='If registration is available for this email, a code will arrive shortly. Check your inbox.';
 const previous=registrations.get(regByEmail.get(email));
 if(!await store.user(email)&&(!previous||Date.now()-previous.created>=60000)&&useLimit('send-cooldown:'+email,1,60000)&&useLimit('send-email:'+email,5,900000)){
  if(previous)clearRegistration(regByEmail.get(email));clearRegistration(cookieValue(req,regCookie));const salt=crypto.randomBytes(16),derived=await new Promise((resolve,reject)=>crypto.scrypt(pass,salt,64,(e,v)=>e?reject(e):resolve(v)));
  const token=crypto.randomBytes(32).toString('hex'),code=String(crypto.randomInt(0,1000000)).padStart(6,'0'),created=Date.now();
  const c={email,name,company,hash:`scrypt:${salt.toString('hex')}:${derived.toString('hex')}`,digest:otpDigest(token,code),created,expires:created+otpTtl,attempts:0,ready:false};registrations.set(token,c);regByEmail.set(email,token);
  try{await deliverOtp(email,code,token,'registration');c.ready=true;}catch{console.error('Registration email delivery failed.');}
  res.setHeader('Set-Cookie',cookie(token,otpTtl/1000,regCookie));
 }
 return registrationPage(req,res,200,generic,true);
}
function csp(nonce){return "default-src 'none'; script-src "+(nonce?"'nonce-"+nonce+"'":"'none'")+"; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'";}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store, private');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','same-origin');res.setHeader('Content-Security-Policy',csp());
 if(!insecure)res.setHeader('Strict-Transport-Security','max-age=31536000');
 const pathname=(req.url||'/').split('?')[0]; const get=req.method==='GET'||req.method==='HEAD';
 try{
 if(pathname==='/register'||pathname==='/register/verify')return await register(req,res,pathname);
 if(get&&pathname==='/healthz')return send(req,res,200,'{"status":"ok"}','application/json');
 if(get&&(pathname==='/'||pathname==='/index.html'))return redirect(res,(await session(req))?'/dashboard':'/login');
 if(get&&pathname==='/login'){if(await session(req))return redirect(res,'/dashboard');return loginPage(req,res,200,'',otpEnabled&&new URL(req.url,'http://localhost').searchParams.get('method')==='email'?'email':'password');}
 if(pathname.startsWith('/api/')){const account=await accountFor(req);if(account&&pathname!=='/api/me'&&req.headers['x-datalab-account']!==accountScope(account))return send(req,res,409,JSON.stringify({error:'Account changed. Reopen your dashboard before continuing.'}),'application/json; charset=utf-8');return await workspaceApi(req,res,pathname,account,originOK,send,revoke);}
 if(get&&(pathname==='/my-workspaces'||pathname==='/dashboard')){const account=await accountFor(req);if(!account)return redirect(res,'/login');return send(req,res,200,personalPage(portal,account));}
 if(get&&pathname==='/reports'){const account=await accountFor(req);if(!account)return redirect(res,'/login');const mode=new URL(req.url,'http://localhost').searchParams.get('mode');if(!['sales','technicians'].includes(mode))return redirect(res,'/dashboard');return send(req,res,200,personalPage(home,account));}
 if(get&&pathname==='/data-cleaning'){const account=await accountFor(req);if(!account)return redirect(res,'/login');const q=new URL(req.url,'http://localhost').searchParams;if(!q.has('new')&&!q.has('workspace'))return redirect(res,'/dashboard');return send(req,res,200,personalPage(workspace,account));}
 if(req.method==='POST'&&pathname==='/login'){
  if(!originOK(req))return loginPage(req,res,403,'Request not allowed. Open the login page directly.');
  const source=loginSource(req);if(!await stagingAuth.limit('source:'+source,60)){res.setHeader('Retry-After','900');return loginPage(req,res,429,'Too many attempts from this connection. Try again in 15 minutes.');}
  let fields;try{fields=await body(req);}catch{return loginPage(req,res,400,'Invalid login request.');}
  const name=(fields.get('username')||'').trim().toLowerCase(),pass=fields.get('password')||'';
  if(name.length>254||pass.length>256)return loginPage(req,res,401,'Incorrect username or password.');
  const accountKey=crypto.createHash('sha256').update(name).digest('hex'),pairBucket='source-account:'+crypto.createHash('sha256').update(source+':'+accountKey).digest('hex');if(!await stagingAuth.limit(pairBucket,10)||!await stagingAuth.limit('account:'+accountKey,60)){res.setHeader('Retry-After','900');return loginPage(req,res,429,'Too many attempts. Try again in 15 minutes.');}
  const u=await store.user(name), ownHash=u?.password_hash;
  const usableHash=typeof ownHash==='string'&&/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/i.test(ownHash);const hp=(usableHash?ownHash:hash).split(':');const actual=await new Promise((resolve,reject)=>crypto.scrypt(pass,Buffer.from(hp[1],'hex'),64,(err,key)=>err?reject(err):resolve(key)));
  if(!usableHash||!u?.active||!crypto.timingSafeEqual(actual,Buffer.from(hp[2],'hex')))return loginPage(req,res,401,'Incorrect username or password.');
  try{await stagingAuth.reset(pairBucket);await stagingAuth.reset('account:'+accountKey);}catch{console.error('Login limiter reset failed');}
  return await startSession(req,res,name);
 }
 if(req.method==='POST'&&pathname==='/otp/request'){
  if(!otpEnabled)return send(req,res,404,'Not found','text/plain; charset=utf-8');
  if(!originOK(req))return loginPage(req,res,403,'Request not allowed. Open the login page directly.','email');
  if(await session(req))return redirect(res,'/dashboard');
  sweep();const ip=req.socket.remoteAddress||'unknown';
  if(!useLimit('send-ip:'+ip,15,15*60000)||!useLimit('send-global',200,15*60000)){res.setHeader('Retry-After','900');return loginPage(req,res,429,'Too many requests. Please try again later.','email');}
  let fields;try{fields=await body(req);}catch{return loginPage(req,res,400,'Invalid request.','email');}
  const email=(fields.get('email')||'').trim().toLowerCase();
  if(!validEmail(email))return loginPage(req,res,400,'Enter a valid email address.','email');
  const generic='If this email is authorized, a code can be sent. Check your inbox and spam folder.';
  const old=latestChallenge.get(email), existing=challenges.get(old);
  // Preserve a previously issued code during the cooldown (including requests from another browser).
  if(await isAuthorizedEmail(email)&&(!existing||Date.now()-existing.created>=resendDelay)&&useLimit('send-cooldown:'+email,1,resendDelay)&&useLimit('send-email:'+email,5,15*60000)){
    const token=crypto.randomBytes(32).toString('hex'),code=String(crypto.randomInt(0,1000000)).padStart(6,'0');
    if(old)removeChallenge(old);clearChallenge(req);
    const created=Date.now(), c={email,digest:otpDigest(token,code),created,expires:created+otpTtl,attempts:0,ready:false};
    challenges.set(token,c);latestChallenge.set(email,token);
    try{await deliverOtp(email,code,token);if(challenges.get(token)===c)c.ready=true;}catch{console.error('OTP email delivery request failed. Check mail provider configuration.');}
    res.setHeader('Set-Cookie',cookie(token,otpTtl/1000,otpCookie));
  }else if(!await isAuthorizedEmail(email)){
    // Never email a non-allowlisted recipient. Match the same public response.
    // Do not revoke an already-issued valid code from this browser.
    if(!challenges.has(cookieValue(req,otpCookie)))res.setHeader('Set-Cookie',cookie(crypto.randomBytes(32).toString('hex'),otpTtl/1000,otpCookie));
  }
  return loginPage(req,res,200,generic,'verify');
 }
 if(req.method==='POST'&&pathname==='/otp/verify'){
  if(!otpEnabled)return send(req,res,404,'Not found','text/plain; charset=utf-8');
  if(!originOK(req))return loginPage(req,res,403,'Request not allowed. Open the login page directly.','verify');
  if(await session(req))return redirect(res,'/dashboard');
  sweep();const ip=req.socket.remoteAddress||'unknown';
  if(!useLimit('verify-ip:'+ip,35,15*60000)||!useLimit('verify-global',500,15*60000)){res.setHeader('Retry-After','900');return loginPage(req,res,429,'Too many attempts. Please try again later.','verify');}
  let fields;try{fields=await body(req);}catch{return loginPage(req,res,400,'Invalid request.','verify');}
  const token=cookieValue(req,otpCookie), c=challenges.get(token), code=(fields.get('code')||'').trim();
  const invalid='Invalid or expired code. Check your email or request a new code.';
  if(!c||!c.ready||c.expires<=Date.now()||!await isAuthorizedEmail(c.email)||latestChallenge.get(c.email)!==token)return loginPage(req,res,401,invalid,'verify');
  if(!useLimit('verify-email:'+c.email,15,15*60000))return loginPage(req,res,429,'Too many attempts. Please try again later.','verify');
  c.attempts++;
  if(!/^\d{6}$/.test(code)||!crypto.timingSafeEqual(otpDigest(token,code),c.digest)){
    if(c.attempts>=5){c.ready=false;return loginPage(req,res,401,'Too many incorrect codes. Request a new code after the resend interval.','verify');}
    return loginPage(req,res,401,invalid,'verify');
  }
  removeChallenge(token);return await startSession(req,res,c.email);
 }
 if(req.method==='POST'&&pathname==='/logout'){if(!originOK(req))return send(req,res,403,'Request not allowed.','text/plain; charset=utf-8');const token=await session(req);if(token)await stagingAuth.remove(token);clearChallenge(req);clearRegistration(cookieValue(req,regCookie));res.setHeader('Set-Cookie',[cookie('',0),cookie('',0,otpCookie),cookie('',0,regCookie)]);return redirect(res,'/login');}
 return send(req,res,404,'Not found','text/plain; charset=utf-8');
 }catch(err){console.error('Request failed:',err.name);if(!res.headersSent)send(req,res,500,'Unable to process request.','text/plain; charset=utf-8');else res.end();}
});
server.requestTimeout=15000;server.headersTimeout=10000;
const host=insecure?'127.0.0.1':(process.env.HOST||'0.0.0.0');
server.on('error',err=>{console.error('Unable to listen:',err.code||err.name, 'Check PORT and hosting startup settings.');process.exitCode=1;});
if(process.env.DATALAB_VERCEL_PREVIEW==='1'){
 const ready=initialize();
 module.exports=async(req,res)=>{try{await ready;server.emit('request',req,res);}catch{res.statusCode=503;res.end('Preview initialization failed');}};
}else initialize().then(()=>{if(/^\d+$/.test(String(port)))server.listen(Number(port),host,()=>console.log('Infinity DataLab is listening on '+host+':'+server.address().port));
else if(!insecure)server.listen(port,()=>console.log('Infinity DataLab is listening on the hosting socket.'));
else throw Error('Local mode requires a numeric PORT.');

}).catch(err=>{console.error('Database initialization failed:',err.message);process.exit(1);});

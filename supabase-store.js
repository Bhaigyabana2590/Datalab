'use strict';
// The secret never leaves the Node server. Every workspace query is owner-scoped.
const crypto=require('node:crypto');
const url=new URL(process.env.SUPABASE_URL||'https://invalid.invalid');
const secret=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'';
if(url.protocol!=='https:'||!url.hostname.endsWith('.supabase.co')||url.pathname!=='/'||url.search||url.hash||url.username||url.password||(!secret.startsWith('sb_secret_')&&!process.env.SUPABASE_SERVICE_ROLE_KEY))throw Error('Configure SUPABASE_URL and SUPABASE_SECRET_KEY (server only).');
const key=process.env.DATALAB_DATA_KEY||'';if(!/^[a-f0-9]{64}$/i.test(key))throw Error('Configure DATALAB_DATA_KEY.');
const k=Buffer.from(key,'hex'),now=()=>new Date().toISOString(),fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const tables={users:'datalab_users',workspaces:'datalab_workspaces',activity:'datalab_activity'};
const eq=v=>'eq.'+v;
async function query(table,params={},method='GET',data,prefer='return=representation'){
 const endpoint=new URL('/rest/v1/'+tables[table],url);for(const [n,v] of Object.entries(params))endpoint.searchParams.set(n,String(v));
 const headers={apikey:secret,Accept:'application/json',Prefer:prefer};if(!secret.startsWith('sb_secret_'))headers.Authorization='Bearer '+secret;if(data!==undefined)headers['Content-Type']='application/json';
 const r=await fetch(endpoint,{method,headers,body:data===undefined?undefined:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!r.ok){await r.body?.cancel();if(r.status===409)fail(409,'Account or workspace conflict.');throw Error('Supabase storage request failed ('+r.status+'). Check setup.sql, API grants and credentials.');}
 const raw=await r.text();return raw?JSON.parse(raw):[];
}
function seal(s,id,owner){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',k,iv);c.setAAD(Buffer.from(id+'\0'+owner));const out=Buffer.concat([c.update(s,'utf8'),c.final()]);return [iv,c.getAuthTag(),out].map(x=>x.toString('base64')).join('.');}
function open(s,id,owner){const [iv,tag,data]=s.split('.').map(x=>Buffer.from(x,'base64'));const d=crypto.createDecipheriv('aes-256-gcm',k,iv);d.setAAD(Buffer.from(id+'\0'+owner));d.setAuthTag(tag);return Buffer.concat([d.update(data),d.final()]).toString('utf8');}
async function user(id){if(!id)return null;return (await query('users',{id:eq(id),limit:1}))[0]||null;}
async function log(actor,action,workspace=null){await query('activity',{},'POST',{actor,action,workspace,at:now()},'return=minimal');}
async function seed(id,name,role,passwordHash=null){await query('users',{on_conflict:'id'},'POST',{id,name,role,password_hash:passwordHash},'resolution=ignore-duplicates,return=minimal');}
async function login(id){await query('users',{id:eq(id)},'PATCH',{last_login:now()});await log(id,'Signed in');}
async function users(){const result=[];for(let offset=0;;offset+=500){const rows=await query('users',{select:'id,name,role,active,created,last_login,company,registration',order:'id.asc',limit:500,offset});result.push(...rows);if(rows.length<500)break;}return result.sort((a,b)=>a.name.localeCompare(b.name));}
async function addUser(actor,id,name,role,passwordHash){await query('users',{},'POST',{id,name,role,password_hash:passwordHash});await log(actor,'Created account: '+id);}
async function register(id,name,company,passwordHash){await query('users',{},'POST',{id,name,company,role:'reviewer',active:0,password_hash:passwordHash,registration:'pending'});await log(id,'Verified registration submitted');}
async function registrationAction(actor,id,what){const rows=await query('users',{id:eq(id),role:eq('reviewer'),registration:eq('pending')},'PATCH',{registration:what==='approve'?'approved':'rejected',active:what==='approve'?1:0});if(!rows.length)fail(400,'No pending registration');await log(actor,what+' registration: '+id);}
async function setActive(actor,id,active){if(actor===id)fail(400,'Cannot change this account');const rows=await query('users',{id:eq(id),role:eq('reviewer'),registration:eq('approved')},'PATCH',{active:active?1:0});if(!rows.length)fail(400,'Cannot change this account');await log(actor,(active?'Enabled ':'Disabled ')+id);}
async function resetPassword(actor,id,passwordHash){const rows=await query('users',{id:eq(id),role:eq('reviewer'),registration:eq('approved')},'PATCH',{password_hash:passwordHash});if(!rows.length)fail(400,'Cannot change this account');await log(actor,'Reset password: '+id);}
async function list(owner){return query('workspaces',{owner:eq(owner),select:'id,name,total,checked,revision,updated,archived',order:'archived.asc,updated.desc',limit:100});}
async function detail(owner,id){const w=(await query('workspaces',{owner:eq(owner),id:eq(id),limit:1}))[0];return w?{...w,payload:JSON.parse(open(w.payload,w.id,w.owner))}:null;}
async function save(owner,id,revision,name,payload,total,checked){const stamp=now();if(!id){if((await list(owner)).length>=100)fail(413,'Workspace limit reached; delete an unused workspace.');id=crypto.randomUUID();await query('workspaces',{},'POST',{id,owner,name,payload:seal(payload,id,owner),total,checked,updated:stamp});await log(owner,'Created workspace',id);return {id,revision:1,updated:stamp};}
 const rows=await query('workspaces',{id:eq(id),owner:eq(owner),revision:eq(revision),archived:eq(0),select:'id,revision,updated'},'PATCH',{name,payload:seal(payload,id,owner),total,checked,revision:revision+1,updated:stamp});if(!rows.length)fail(409,'Workspace changed, archived or no longer accessible. Reopen before editing.');try{await log(owner,'Saved workspace revision '+(revision+1),id);}catch{console.error('Workspace revision activity log failed');}return rows[0];}
async function action(owner,id,what,revision){const filter={owner:eq(owner),id:eq(id),revision:eq(revision),select:'id,revision'};const rows=what==='delete'?await query('workspaces',filter,'DELETE'):await query('workspaces',filter,'PATCH',{archived:what==='archive'?1:0,revision:revision+1,updated:now()});if(!rows.length)fail(409,'Workspace changed or is unavailable. Refresh and retry.');await log(owner,what,id);}
async function initializeAdminHash(id,passwordHash){await query('users',{id:eq(id),role:eq('admin'),password_hash:'is.null'},'PATCH',{password_hash:passwordHash},'return=minimal');}
async function dashboard(){const [u,w,a]=await Promise.all([users(),query('workspaces',{select:'owner,id,total,checked,updated,archived',order:'updated.desc',limit:500}),query('activity',{select:'actor,action,workspace,at',order:'id.desc',limit:100})]);return {users:u,workspaces:w,activity:a};}
module.exports={user,seed,login,users,addUser,register,registrationAction,setActive,resetPassword,list,detail,save,action,dashboard,log,initializeAdminHash};

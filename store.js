'use strict';
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const key=process.env.DATALAB_DATA_KEY||'';
if(!/^[a-f0-9]{64}$/i.test(key))throw Error('Set DATALAB_DATA_KEY to 64 random hex characters. Back it up securely.');
const dir=process.env.DATALAB_DATA_DIR||path.join(__dirname,'storage');
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const dbpath=path.join(dir,'datalab.sqlite');const db=new DatabaseSync(dbpath);fs.chmodSync(dbpath,0o600);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','reviewer')), active INTEGER NOT NULL DEFAULT 1, password_hash TEXT, created TEXT NOT NULL,last_login TEXT);
CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, payload TEXT NOT NULL, total INTEGER NOT NULL, checked INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS workspace_owner ON workspaces(owner,archived,updated);
CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,workspace TEXT,at TEXT NOT NULL);`);
for(const [name,def] of [['company',"TEXT NOT NULL DEFAULT ''"],['registration',"TEXT NOT NULL DEFAULT 'approved'"]])if(!db.prepare('PRAGMA table_info(users)').all().some(c=>c.name===name))db.exec(`ALTER TABLE users ADD COLUMN ${name} ${def}`);
const now=()=>new Date().toISOString(), k=Buffer.from(key,'hex');
function log(actor,action,workspace=null){db.prepare('INSERT INTO activity(actor,action,workspace,at) VALUES (?,?,?,?)').run(actor,action,workspace,now());}
function seal(s,id,owner){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',k,iv);c.setAAD(Buffer.from(id+'\0'+owner));const out=Buffer.concat([c.update(s,'utf8'),c.final()]);return [iv,c.getAuthTag(),out].map(x=>x.toString('base64')).join('.');}
function open(s,id,owner){const [iv,tag,data]=s.split('.').map(x=>Buffer.from(x,'base64'));const d=crypto.createDecipheriv('aes-256-gcm',k,iv);d.setAAD(Buffer.from(id+'\0'+owner));d.setAuthTag(tag);return Buffer.concat([d.update(data),d.final()]).toString('utf8');}
const user=id=>db.prepare('SELECT * FROM users WHERE id=?').get(id);
function seed(id,name,role,passwordHash=null){db.prepare('INSERT OR IGNORE INTO users(id,name,role,password_hash,created) VALUES(?,?,?,?,?)').run(id,name,role,passwordHash,now());}
function login(id){db.prepare('UPDATE users SET last_login=? WHERE id=?').run(now(),id);log(id,'Signed in');}
function users(){return db.prepare('SELECT id,name,role,active,created,last_login,company,registration FROM users ORDER BY name').all();}
function addUser(actor,id,name,role,passwordHash){if(user(id))throw Object.assign(Error('Account already exists'),{status:409});seed(id,name,role,passwordHash);log(actor,'Created account: '+id);}
function setActive(actor,id,active){const u=user(id);if(!u||id===actor||u.role==='admin'||u.registration!=='approved')throw Object.assign(Error('Cannot change this account'),{status:400});db.prepare('UPDATE users SET active=? WHERE id=?').run(active?1:0,id);log(actor,(active?'Enabled ':'Disabled ')+id);}
function resetPassword(actor,id,passwordHash){const u=user(id);if(!u||u.role==='admin'||u.registration!=='approved')throw Object.assign(Error('Cannot change this account'),{status:400});db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHash,id);log(actor,'Reset password: '+id);}
function list(owner){return db.prepare('SELECT id,name,total,checked,revision,updated,archived FROM workspaces WHERE owner=? ORDER BY archived,updated DESC').all(owner);}
function detail(owner,id){const w=db.prepare('SELECT * FROM workspaces WHERE id=? AND owner=?').get(id,owner);if(!w)return null;return {...w,payload:JSON.parse(open(w.payload,w.id,w.owner))};}
function save(owner,id,revision,name,payload,total,checked){const stamp=now();if(!id){if(db.prepare('SELECT count(*) n FROM workspaces WHERE owner=?').get(owner).n>=100)throw Object.assign(Error('Workspace limit reached; delete an unused workspace.'),{status:413});id=crypto.randomUUID();db.prepare('INSERT INTO workspaces(id,owner,name,payload,total,checked,updated) VALUES(?,?,?,?,?,?,?)').run(id,owner,name,seal(payload,id,owner),total,checked,stamp);log(owner,'Created workspace',id);return {id,revision:1,updated:stamp};}
 const r=db.prepare('UPDATE workspaces SET name=?,payload=?,total=?,checked=?,revision=revision+1,updated=? WHERE id=? AND owner=? AND revision=? AND archived=0').run(name,seal(payload,id,owner),total,checked,stamp,id,owner,revision);if(!r.changes)throw Object.assign(Error('Workspace changed, archived or no longer accessible. Reopen before editing.'),{status:409});return {id,revision:revision+1,updated:stamp};}
function action(owner,id,what,revision){const q=what==='delete'?'DELETE FROM workspaces WHERE owner=? AND id=? AND revision=?':'UPDATE workspaces SET archived=?,revision=revision+1 WHERE owner=? AND id=? AND revision=?';const r=what==='delete'?db.prepare(q).run(owner,id,revision):db.prepare(q).run(what==='archive'?1:0,owner,id,revision);if(!r.changes)throw Object.assign(Error('Workspace changed or is unavailable. Refresh and retry.'),{status:409});log(owner,what,id);}
function dashboard(){return {users:users(),workspaces:db.prepare('SELECT owner,id,total,checked,updated,archived FROM workspaces ORDER BY updated DESC LIMIT 500').all(),activity:db.prepare('SELECT actor,action,workspace,at FROM activity ORDER BY id DESC LIMIT 100').all()};}
function register(id,name,company,passwordHash){if(user(id))throw Object.assign(Error('Account already exists'),{status:409});db.prepare("INSERT INTO users(id,name,company,role,active,password_hash,created,registration) VALUES(?,?,?,'reviewer',0,?,?,'pending')").run(id,name,company,passwordHash,now());log(id,'Verified registration submitted');}
function registrationAction(actor,id,what){const r=db.prepare("UPDATE users SET registration=?,active=? WHERE id=? AND role='reviewer' AND registration='pending'").run(what==='approve'?'approved':'rejected',what==='approve'?1:0,id);if(!r.changes)throw Object.assign(Error('No pending registration'),{status:400});log(actor,what+' registration: '+id);}
module.exports={register,registrationAction,user,seed,login,users,addUser,setActive,resetPassword,list,detail,save,action,dashboard,log};

'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const config=require('./config');
const fail=m=>{console.error(m);process.exit(1);};
if(process.argv.length<3||process.argv.length>4)fail('Usage: npm run setup -- admin@example.com [https://your-domain.com]');
const email=process.argv[2].trim().toLowerCase();if(email.length>254||!/^[^\s@,<>"'=#\\]+@[^\s@,<>"'=#\\]+\.[^\s@,<>"'=#\\]+$/.test(email))fail('Enter a valid administrator email.');
const url=process.argv[3]||'http://localhost:3000';let u;try{u=new URL(url);}catch{fail('Invalid origin.');}
const local=u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname);
if((!local&&u.protocol!=='https:')||u.username||u.password||u.pathname!=='/'||u.search||u.hash)fail('Use an HTTPS site origin, or http://localhost:3000 for local testing.');
const f=config.file(),dir=path.dirname(f),storage=path.join(dir,'storage');
if(fs.existsSync(f)||fs.existsSync(path.join(storage,'datalab.sqlite'))||fs.existsSync(path.join(__dirname,'storage','datalab.sqlite'))||process.env.DATALAB_DATA_KEY||process.env.DATALAB_USERNAME||process.env.DATALAB_DATA_DIR)fail('Existing setup detected. Keep your current encryption key, database and administrator settings. This command is for new installations only.');
if(/"|\r|\n/.test(storage))fail('Choose a config path without quotes or line breaks.');
const password=crypto.randomBytes(24).toString('base64url'),salt=crypto.randomBytes(16),hash=`scrypt:${salt.toString('hex')}:${crypto.scryptSync(password,salt,64).toString('hex')}`;
fs.mkdirSync(dir,{recursive:true,mode:0o700});
fs.writeFileSync(f,[`DATALAB_USERNAME=${email}`,`DATALAB_PASSWORD_HASH=${hash}`,`DATALAB_DATA_KEY=${crypto.randomBytes(32).toString('hex')}`,`DATALAB_DATA_DIR="${storage}"`,`DATALAB_ORIGIN=${u.origin}`,`DATALAB_LOCAL_HTTP=${local?'1':'0'}`,...(local?[`PORT=${u.port||80}`]:[])].join('\n')+'\n',{flag:'wx',mode:0o600});
console.log('Configuration created at '+f+'\nAdministrator: '+email+'\nTemporary initial password (save privately): '+password+'\nBack up the configuration securely. Run npm start and open '+u.origin+'.');

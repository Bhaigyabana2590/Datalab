'use strict';
// Isolated smoke-test only. No real email, Supabase, or production secrets are used.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
let handler;
module.exports=async(req,res)=>{
 if(process.env.VERCEL_ENV!=='preview'){res.statusCode=403;return res.end('Preview deployment only.');}
 if(!handler){
  const hosts=[process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL].filter(v=>v&&/^[a-z0-9.-]+\.vercel\.app$/i.test(v));
  if(!hosts.length){res.statusCode=503;return res.end('Preview origin unavailable.');}
  for(const key of ['DATALAB_PASSWORD_HASH','DATALAB_CONFIG_FILE','DATALAB_OTP_EMAILS','RESEND_API_KEY','DATALAB_OTP_FROM','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','DATALAB_LOCAL_HTTP'])delete process.env[key];
  Object.assign(process.env,{DATALAB_VERCEL_PREVIEW:'1',DATALAB_STORAGE:'sqlite',DATALAB_USERNAME:'reviewer@example.test',DATALAB_ADMIN_NAME:'Preview tester',DATALAB_ADMIN_PASSWORD:'DataLab-Preview-Only-2026',DATALAB_DATA_KEY:crypto.randomBytes(32).toString('hex'),DATALAB_DATA_DIR:fs.mkdtempSync(path.join(os.tmpdir(),'datalab-preview-')),DATALAB_ORIGIN:'https://'+hosts[0],DATALAB_EXTRA_ORIGINS:hosts.slice(1).map(h=>'https://'+h).join(',')});
  handler=require('../app');
 }
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/preview.js'||url.pathname==='/api/preview'){
  const target=url.searchParams.get('__dlpath')||'/';url.searchParams.delete('__dlpath');
  if(!/^\/(?!\/)[^?#]*$/.test(target)){res.statusCode=400;return res.end('Invalid route');}
  req.url=target+(url.searchParams.size?'?'+url.searchParams.toString():'');
 }
 return handler(req,res);
};

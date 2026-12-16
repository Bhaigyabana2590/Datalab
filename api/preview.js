'use strict';
let handler;
module.exports=async(req,res)=>{
 if(process.env.VERCEL_ENV!=='preview'){res.statusCode=403;return res.end('Preview deployment only.');}
 const hosts=[process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL].filter(v=>v&&/^[a-z0-9.-]+\.vercel\.app$/i.test(v));
 const ready=hosts.length&&process.env.DATALAB_STORAGE==='supabase'&&process.env.SUPABASE_URL==='https://orsklkaotufgjovydevx.supabase.co'&&/^sb_secret_/.test(process.env.SUPABASE_SECRET_KEY||'')&&/^[a-f0-9]{64}$/i.test(process.env.DATALAB_DATA_KEY||'')&&process.env.DATALAB_USERNAME&&((process.env.DATALAB_ADMIN_PASSWORD||'').length>=12||(process.env.DATALAB_PASSWORD_HASH||'').startsWith('scrypt:'));
 if(!handler&&!ready){res.statusCode=503;res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');return res.end('DataLab staging: configure the staging Supabase key, encryption key, and administrator credentials in Vercel Preview settings.');}
 if(!handler){
  for(const key of ['DATALAB_CONFIG_FILE','DATALAB_OTP_EMAILS','RESEND_API_KEY','DATALAB_OTP_FROM','SUPABASE_SERVICE_ROLE_KEY','DATALAB_LOCAL_HTTP'])delete process.env[key];
  Object.assign(process.env,{DATALAB_VERCEL_PREVIEW:'1',DATALAB_ORIGIN:'https://'+hosts[0],DATALAB_EXTRA_ORIGINS:hosts.slice(1).map(h=>'https://'+h).join(',')});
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

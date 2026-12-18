'use strict';
const crypto=require('node:crypto');
const base='https://orsklkaotufgjovydevx.supabase.co';
if(process.env.SUPABASE_URL!==base)throw Error('Staging must use its isolated database.');
const key=process.env.SUPABASE_SECRET_KEY;
if(!key||!key.startsWith('sb_secret_'))throw Error('Staging secret key required.');
const digest=v=>crypto.createHash('sha256').update(v).digest('hex');
async function request(resource,params={},method='GET',body){
 const url=new URL('/rest/v1/'+resource,base);
 for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const r=await fetch(url,{method,headers:{apikey:key,Accept:'application/json','Content-Type':'application/json',Prefer:'return=minimal'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!r.ok){await r.body?.cancel();throw Error('Staging authentication storage failed ('+r.status+')');}
 const raw=await r.text();return raw?JSON.parse(raw):null;
}
async function get(token){if(!/^[a-f0-9]{64}$/.test(token))return null;const rows=await request('datalab_sessions',{token_hash:'eq.'+digest(token),expires_at:'gt.'+new Date().toISOString(),select:'account_id',limit:'1'});return rows?.[0]||null;}
async function create(token,id,expires){await request('datalab_sessions',{expires_at:'lte.'+new Date().toISOString()},'DELETE');await request('datalab_sessions',{},'POST',{token_hash:digest(token),account_id:id,expires_at:new Date(expires).toISOString()});}
async function remove(token){if(/^[a-f0-9]{64}$/.test(token))await request('datalab_sessions',{token_hash:'eq.'+digest(token)},'DELETE');}
async function revoke(id){await request('datalab_sessions',{account_id:'eq.'+id},'DELETE');}
async function limit(bucket,max){return await request('rpc/datalab_take_login_attempt',{},'POST',{p_bucket:bucket,p_max:max})===true;}
async function reset(bucket){await request('datalab_login_limits',{bucket:'eq.'+bucket},'DELETE');}
module.exports={get,create,remove,revoke,limit,reset};

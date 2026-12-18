'use strict';
// Version 1 snapshots remain readable. All new writes are bounded and validated.
const MAX_BYTES=3_500_000, MAX_ROWS=5000, MAX_COLUMNS=100, MAX_CELL=12000;
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const reserved=new Set(['__proto__','constructor','prototype']);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const keyOk=k=>typeof k==='string'&&/^lead-[1-9]\d{0,8}$/.test(k);
const reviewOutcomes=new Set(['duplicate','different_customers','related_accounts','needs_more_info']);
const isSensitive=key=>/\b(?:credit\s*card|debit\s*card|card|cc|payment)\s*(?:number|no\.?|#|pan|full\s*number)\b|^(?:pan|primary\s*account\s*number|(?:card\s*)?(?:cvv|cvc|ccv)(?:\s*(?:2|code|number|value))?|(?:card\s*)?security\s*(?:code|number|value)|(?:card\s*)?verification\s*(?:code|value))$|\b(?:card|cc|payment|bank)\s*(?:vault|token|secret|api\s*key)\b/i.test(String(key).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').trim());
function scrub(value,key=''){
 if(value==null||value==='')return value;
 if(isSensitive(key))return '[SENSITIVE PAYMENT DATA REMOVED]';
 if(typeof value!=='string'&&typeof value!=='number')return value;
 const v=String(value),clean=v.replace(/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g,part=>{const ds=part.replace(/\D/g,'');let sum=0;for(let i=ds.length-1;i>=0;i--){let x=+ds[i];if((ds.length-1-i)%2)x=x*2>9?x*2-9:x*2;sum+=x;}return ds.length>=13&&sum%10===0?'[CARD NUMBER REMOVED]':part;}).replace(/\b(?:CVV2?|CVC2?|CCV2?|security\s*code)\s*[:#=-]\s*\d{3,4}\b/gi,'[SECURITY CODE REMOVED]');
 return clean===v?value:clean;
}
function sanitize(v,key='',depth=0){
 if(depth>24)fail(400,'Invalid workspace nesting.');
 if(v==null||typeof v!=='object')return scrub(v,key);
 if(isSensitive(key))return '[SENSITIVE PAYMENT DATA REMOVED]';
 if(Array.isArray(v))return v.map(x=>sanitize(x,key,depth+1));
 const out=Object.create(null);
 for(const [k,x] of Object.entries(v)){if(reserved.has(k.toLowerCase()))fail(400,'Reserved workspace field.');out[k]=sanitize(x,k,depth+1);}
 if(typeof out.field==='string')for(const prop of ['before','after','value'])if(Object.hasOwn(out,prop))out[prop]=sanitize(out[prop],out.field,depth+1);
 return out;
}
function snapshot(input){
 const invalid=()=>fail(400,'Invalid workspace snapshot. Reopen the workspace or export and upload a fresh CSV.');
 if(!plain(input)||input.version!==1||typeof input.datasetName!=='string'||input.datasetName.length>512)invalid();
 const {rows,originalRows,dataHeaders,keys,reviewedRows,reviewDecisions}=input;
 if(!Array.isArray(rows)||!rows.length||rows.length>MAX_ROWS||!Array.isArray(originalRows)||originalRows.length<rows.length||originalRows.length>MAX_ROWS||!Array.isArray(dataHeaders)||!dataHeaders.length||dataHeaders.length>MAX_COLUMNS||originalRows.length*dataHeaders.length>250000)invalid();
 if(dataHeaders.some(h=>typeof h!=='string'||!h.trim()||h.length>256||reserved.has(h.toLowerCase()))||new Set(dataHeaders.map(h=>h.toLowerCase())).size!==dataHeaders.length)invalid();
 const headers=new Set(dataHeaders);
 for(const row of [...rows,...originalRows])if(!plain(row)||Object.keys(row).length!==headers.size||Object.keys(row).some(h=>!headers.has(h))||Object.values(row).some(v=>v!==null&&(typeof v!=='string'||v.length>MAX_CELL)))invalid();
 if(!Array.isArray(keys)||keys.length!==rows.length||keys.some(k=>!keyOk(k))||new Set(keys).size!==keys.length||!Number.isSafeInteger(input.rowKeySequence)||input.rowKeySequence<Math.max(...keys.map(k=>+k.slice(5)))||input.rowKeySequence>999999999)invalid();
 const index=i=>Number.isInteger(i)&&i>=0&&i<rows.length;
 if(!Array.isArray(reviewedRows)||reviewedRows.length>rows.length||reviewedRows.some(i=>!index(i))||new Set(reviewedRows).size!==reviewedRows.length)invalid();
 if(!Array.isArray(reviewDecisions)||reviewDecisions.length>10000)invalid();
 const seen=new Set(),blocked=new Set();
 for(const item of reviewDecisions){
  if(!Array.isArray(item)||item.length!==2||!plain(item[1]))invalid();
  const [k,d]=item;
  if(!index(d.rowA)||!index(d.rowB)||d.rowA>=d.rowB||k!==d.rowA+'|'+d.rowB||seen.has(k)||!reviewOutcomes.has(d.decision)||!Array.isArray(d.matchReasons)||d.matchReasons.some(s=>typeof s!=='string')||!validTime(d.reviewedAt)||typeof d.reviewer!=='string'||typeof d.note!=='string')invalid();
  seen.add(k);if(d.decision==='needs_more_info'){blocked.add(d.rowA);blocked.add(d.rowB);}
 }
 const history=['reviewHistory','fieldChanges','verificationHistory','dpSavedEdits','removedExactRows'];
 for(const field of history)if(!Array.isArray(input[field])||input[field].length>10000||input[field].some(v=>!plain(v)))invalid();
 for(const field of ['fieldStatuses','verificationState']){
  const entries=input[field];if(!Array.isArray(entries)||entries.length>250000)invalid();
  for(const item of entries)if(!Array.isArray(item)||item.length!==2||typeof item[0]!=='string'||(field==='fieldStatuses'?(!keyOk(item[0])||!Array.isArray(item[1])||item[1].some(h=>!headers.has(h))):(!plain(item[1])||!keyOk(item[1].key)||!headers.has(item[1].field)||item[0]!==item[1].key+'|'+item[1].field||!['verified','needs_confirmation','unverified'].includes(item[1].status)||!validTime(item[1].at))))invalid();
 }
 if(!plain(input.auditRuleConfig)||!plain(input.dpRuleDraft))invalid();
 for(const field of ['reviewWindow','freshnessWindow'])if(!Number.isFinite(input[field])||input[field]<1||input[field]>36500)invalid();
 if(typeof input.requireCardOnFile!=='boolean')invalid();
 const clean=sanitize(input);
 clean.reviewedRows=reviewedRows.filter(i=>!blocked.has(i));
 const payload=JSON.stringify(clean);
 if(Buffer.byteLength(payload)>MAX_BYTES-10000)fail(413,'Saved workspace exceeds the safe size limit. Export CSV or split the dataset.');
 return {payload,total:rows.length,checked:clean.reviewedRows.length};
}
function validTime(v){return typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v));}
module.exports={snapshot,sanitize,scrub,MAX_BYTES,MAX_ROWS,MAX_COLUMNS,MAX_CELL};

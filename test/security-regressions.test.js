'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {snapshot,sanitize,MAX_BYTES}=require('../snapshot-policy');
const html=fs.readFileSync('private/index.html','utf8'),reports=fs.readFileSync('home.html','utf8');
function extract(s,name,end){const a=s.indexOf(name),b=s.indexOf(end,a+name.length);assert.ok(a>=0&&b>a);return s.slice(a,b);}
function fixture(){return {version:1,datasetName:'synthetic.csv',rows:[{Name:'Alpha',CVV:'123'},{Name:'Beta',CVV:''}],originalRows:[{Name:'Alpha',CVV:'123'},{Name:'Beta',CVV:''}],dataHeaders:['Name','CVV'],keys:['lead-1','lead-2'],rowKeySequence:2,reviewedRows:[0,1],reviewDecisions:[],reviewHistory:[],fieldChanges:[],fieldStatuses:[],verificationState:[],verificationHistory:[],dpSavedEdits:[],removedExactRows:[],auditRuleConfig:{version:2,builtin:{},custom:[]},dpRuleDraft:{version:2,builtin:{},custom:[]},reviewWindow:30,freshnessWindow:180,requireCardOnFile:false};}
test('snapshot accepts current client shape, redacts payment fields, and rejects malformed rows, keys and histories',()=>{
 const s=snapshot(fixture());assert.equal(s.total,2);assert.equal(s.checked,2);assert.equal(JSON.parse(s.payload).rows[0].CVV,'[SENSITIVE PAYMENT DATA REMOVED]');
 for(const patch of [{keys:['a','b']},{originalRows:[]},{verificationHistory:'bad'},{reviewedRows:[99]},{dataHeaders:['Name','__proto__']},{rowKeySequence:0},{reviewDecisions:[['0|1',{rowA:0,rowB:2,decision:'duplicate'}]]}])assert.throws(()=>snapshot({...fixture(),...patch}),{status:400});
});
test('numeric payment data and history values are scrubbed; metadata remains',()=>{
 const data=sanitize({CVV:123,cardNumber:4111111111111111,cardLast4:'1111',history:[{field:'CVV',before:789,after:321,value:545}],note:'CVV: 123'});
 assert.equal(data.CVV,'[SENSITIVE PAYMENT DATA REMOVED]');assert.equal(data.cardNumber,'[SENSITIVE PAYMENT DATA REMOVED]');assert.equal(data.cardLast4,'1111');assert.equal(data.history[0].after,'[SENSITIVE PAYMENT DATA REMOVED]');assert.equal(data.note,'[SECURITY CODE REMOVED]');
 assert.throws(()=>sanitize(JSON.parse('{"__proto__":{"polluted":true}}')),{status:400});
});
test('needs-more-info cannot count as reviewed in saved progress',()=>{
 const f=fixture();f.reviewDecisions=[['0|1',{rowA:0,rowB:1,decision:'needs_more_info',reviewedAt:new Date().toISOString(),reviewer:'Synthetic',note:'',matchReasons:['Phone']}]];
 assert.equal(snapshot(f).checked,0);
});
test('server imposes payload byte budget before storage',()=>{
 const f=fixture();f.rows=Array.from({length:200},()=>({Name:'界'.repeat(8000),CVV:''}));f.originalRows=f.rows;f.keys=f.rows.map((_,i)=>'lead-'+(i+1));f.rowKeySequence=200;f.reviewedRows=[];
 assert.throws(()=>snapshot(f),{status:413});assert.equal(MAX_BYTES,3500000);
});
test('both upload surfaces use bounded CSV parser, reject reserved labels and malformed CSV',()=>{
 for(const s of [html,reports]){
  const code=s.slice(s.indexOf('const DP_FILE_LIMIT='));// reports next function may differ, parse separately
  const end=code.indexOf('dpValidateMatrix(out);return out;');assert.ok(end>0);
  const parser=code.slice(0,code.indexOf('\n}',end)+2);
  const c=vm.createContext({});vm.runInContext(parser+';globalThis.parse=parseCSV;globalThis.header=dpSafeHeader;',c);
  assert.equal(JSON.stringify(c.parse('Name,Note\n"Alpha","A, B"\n')),JSON.stringify([['Name','Note'],['Alpha','A, B']]));
  assert.throws(()=>c.parse('a\n"b'),/unfinished/);assert.throws(()=>c.parse('a\n"b"x'),/Unexpected/);
  assert.throws(()=>c.parse('a\n'+('x\n'.repeat(5001))),/5,000/);
  assert.throws(()=>c.parse('x,'.repeat(101)),/safety/);assert.throws(()=>c.header('__proto__'),/Reserved/);
 }
});
test('dates preserve time and offset and reject calendar-invalid values on both pages',()=>{
 for(const s of [html,reports]){
  const a=s.indexOf('function parseAuditDate('),b=s.indexOf('\n}',a)+2,c=vm.createContext({isMissingValue:v=>!v});
  vm.runInContext(s.slice(a,b)+';globalThis.parse=parseAuditDate;',c);
  assert.equal(c.parse('12/18/2026 17:00')-c.parse('12/18/2026 09:00'),8*3600000);
  assert.equal(c.parse('12/18/2026 5:00 PM -0500'),Date.parse('2026-12-18T22:00:00Z'));
  assert.equal(c.parse('02/30/2026'),null);assert.equal(c.parse('2026-12-18T25:00:00Z'),null);
 }
});
test('one resolved pair cannot check a record with another open pair',()=>{
 const f=extract(html,'function decisionsForRow(index)','// Infinity DataLab Verification Center');
 const c=vm.createContext({rows:[{}, {}, {}],latestAudit:{flagsByIndex:[[{otherIndex:1},{otherIndex:2}],[{otherIndex:0}],[{otherIndex:0}]],customLimits:[]},reviewDecisions:new Map([['0|1',{rowA:0,rowB:1,decision:'duplicate'}]]),reviewedRows:new Set([0,1,2])});
 vm.runInContext(f+';globalThis.can=canCheckRecord;globalThis.reconcile=reconcileReviewedRows;',c);
 assert.equal(c.can(0),false);assert.equal(c.can(1),true);c.reconcile();assert.deepEqual([...c.reviewedRows],[1]);
 c.reviewDecisions.set('0|2',{rowA:0,rowB:2,decision:'needs_more_info'});assert.equal(c.can(0),false);
 c.reviewDecisions.set('0|2',{rowA:0,rowB:2,decision:'related_accounts'});assert.equal(c.can(0),true);
 c.latestAudit.customLimits=[{}];assert.equal(c.can(0),false);
});
test('candidate generation stays bounded on a pathological repeated group',()=>{
 const f=extract(html,'const customLimits=[],candidatePairs=new Set();',' for(const pairKey of candidatePairs)');
 const c=vm.createContext({groups:new Map([['same',Array.from({length:5000},(_,i)=>i)]])});
 vm.runInContext(f+';globalThis.count=candidatePairs.size;globalThis.warning=customLimits.length;',c,{timeout:1000});
 assert.ok(c.count<=10000);assert.equal(c.warning,1);
});
test('all inline scripts compile and remote vulnerable SheetJS is absent',()=>{
 for(const s of [html,reports,fs.readFileSync('portal.html','utf8'),fs.readFileSync('login.html','utf8')]){
  assert.doesNotMatch(s,/xlsx@0\.18\.5|cdn\.jsdelivr\.net\/npm\/xlsx/);
  for(const match of s.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))new vm.Script(match[1]);
 }
});
test('XLSX export writes inline strings, including formula-looking and +1 phone values',async()=>{
 const f=extract(html,'const DataLabWorkbook=','async function exportWorkbook');
 const c=vm.createContext({TextEncoder,Blob,scrubSensitivePaymentValue:(_,v)=>String(v??'')});
 vm.runInContext(f+';globalThis.writer=DataLabWorkbook;',c);
 const w=c.writer.utils.book_new();c.writer.utils.book_append_sheet(w,c.writer.utils.aoa_to_sheet([['Phone','Value'],['+1 555 123 4444','=2+2']]),'Demo');
 const b=Buffer.from(await c.writer.build(w).arrayBuffer());assert.equal(b.readUInt32LE(0),0x04034b50);assert.ok(b.includes('t="inlineStr"'));assert.ok(b.includes('+1 555 123 4444'));assert.ok(b.includes('=2+2'));assert.ok(!b.includes('<f>'));
});

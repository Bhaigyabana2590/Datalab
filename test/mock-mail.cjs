// Test-only preload. Never use this in hosting startup.
const fs=require('node:fs');const actual=global.fetch;
global.fetch=async (url,opts)=>{if(String(url)==='https://api.resend.com/emails'){const p=JSON.parse(opts.body);fs.appendFileSync(process.env.TEST_MAIL_LOG,JSON.stringify(p)+'\n');return new Response('{}',{status:200});}return actual(url,opts);};

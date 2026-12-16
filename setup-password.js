'use strict';
const crypto=require('node:crypto');
let chunks=[];process.stdin.on('data',d=>chunks.push(d));process.stdin.on('end',()=>{const p=Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/,'');if(p.length<12||p.length>256){console.error('Use a password of 12–256 characters.');process.exit(1);}const salt=crypto.randomBytes(16);console.log(`scrypt:${salt.toString('hex')}:${crypto.scryptSync(p,salt,64).toString('hex')}`);});

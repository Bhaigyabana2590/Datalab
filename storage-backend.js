'use strict';
const mode=process.env.DATALAB_STORAGE||'sqlite';
if(!['sqlite','supabase'].includes(mode))throw Error('DATALAB_STORAGE must be sqlite or supabase.');
module.exports=mode==='supabase'?require('./supabase-store'):require('./store');

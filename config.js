'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
function file(){return path.resolve(process.env.DATALAB_CONFIG_FILE||path.join(os.homedir(),'.infinity-datalab','config.env'));}
function load(){
 if(typeof process.loadEnvFile!=='function'||Number(process.versions.node.split('.')[0])<22||Number(process.versions.node.split('.')[0])===22&&Number(process.versions.node.split('.')[1])<13){throw Error('Infinity DataLab requires Node.js 22.13+ (or Node.js 24). Select Node.js 22 or 24 in your hosting panel.');}
 const p=file();if(fs.existsSync(p))process.loadEnvFile(p);else if(process.env.DATALAB_CONFIG_FILE)throw Error('DATALAB_CONFIG_FILE does not exist. Run npm run setup or correct the path.');
}
module.exports={file,load};

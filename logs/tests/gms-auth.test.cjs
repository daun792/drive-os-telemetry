// PJT4 F408: GMS 중계 함수가 기본 계정(익명)과 권한 없는 계정을 서버에서 거부하는지 확인합니다. 외부 호출 없음.
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const path=require('node:path');const {Writable}=require('node:stream');

function load({tokens,roles}){
 const upstream=[];
 const context={exports:{},module:{},console:{warn(){},error(){}},process:{env:{GCLOUD_PROJECT:'demo-pjt4'}},setTimeout,clearTimeout,AbortController,
  fetch:async(url,init)=>{upstream.push({url,init});return new Response('{"choices":[{"message":{"content":"ok"}}]}',{status:200,headers:{'content-type':'application/json'}});},
  require:name=>{
   if(name==='firebase-functions/v2/https')return {onRequest:(opts,fn)=>fn};
   if(name==='firebase-functions/params')return {defineSecret:()=>({value:()=>'secret'}),defineString:(n,o)=>({value:()=>o.default})};
   if(name==='firebase-admin/app')return {getApps:()=>[1],initializeApp(){}};
   if(name==='firebase-admin/auth')return {getAuth:()=>({verifyIdToken:async t=>{if(!tokens[t])throw new Error('bad');return tokens[t];}})};
   if(name==='firebase-admin/firestore')return {getFirestore:()=>({doc:p=>({get:async()=>({get:f=>(roles[p.split('/')[1]]||{})[f]})})})};
   if(name==='node:stream')return require('node:stream');
   throw Error(name);
  }};
 context.module.exports=context.exports;
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../functions/gms.js'),'utf8'),context);
 return {handler:context.exports.__handler,upstream};
}
function call(handler,token){
 const req={method:'POST',body:{messages:[{role:'user',content:'안녕'}],stream:false},get:h=>({origin:'http://localhost:5500',authorization:token?`Bearer ${token}`:''})[h.toLowerCase()]};
 // 성공 경로는 상류 응답을 res로 pipe하므로 실제 Writable 스트림이어야 합니다.
 return new Promise(resolve=>{const chunks=[];const res=new Writable({write(c,e,cb){chunks.push(Buffer.from(c));cb();}});res.statusCode=0;res.headersSent=false;
  Object.assign(res,{set(){return res;},type(){return res;},status(c){res.statusCode=c;return res;},json(b){resolve({status:res.statusCode,body:b});},send(b){resolve({status:res.statusCode,body:b});}});
  res.on('finish',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString()}));handler(req,res);});
}
const tokens={anon:{uid:'a1',firebase:{sign_in_provider:'anonymous'}},member:{uid:'u1',firebase:{sign_in_provider:'password'}},norole:{uid:'u2',firebase:{sign_in_provider:'google.com'}},admin:{uid:'u3',firebase:{sign_in_provider:'password'}}};
const roles={u1:{role:'user'},u2:{},u3:{role:'admin'}};

test('기본 계정(익명) 토큰은 403으로 거부하고 GMS를 호출하지 않음',async()=>{const {handler,upstream}=load({tokens,roles});const r=await call(handler,'anon');assert.equal(r.status,403);assert.match(r.body.error,/기본 계정/);assert.equal(upstream.length,0);});
test('users 문서에 허가된 권한이 없으면 403',async()=>{const {handler,upstream}=load({tokens,roles});const r=await call(handler,'norole');assert.equal(r.status,403);assert.equal(upstream.length,0);});
test('토큰이 없거나 위조되면 401',async()=>{const {handler}=load({tokens,roles});assert.equal((await call(handler,'')).status,401);assert.equal((await call(handler,'forged')).status,401);});
test('일반 사용자·관리자는 GMS로 중계',async()=>{for(const t of ['member','admin']){const {handler,upstream}=load({tokens,roles});const r=await call(handler,t);assert.equal(r.status,200);assert.match(r.body,/ok/);assert.equal(upstream.length,1);assert.match(upstream[0].init.headers.Authorization,/Bearer secret/);}});

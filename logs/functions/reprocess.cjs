/* Reclassify older cloud records from preserved raw logs. Default: read-only. */
'use strict';
const {initializeApp, applicationDefault} = require('firebase-admin/app');
const {getFirestore, Timestamp, FieldValue, FieldPath} = require('firebase-admin/firestore');
const {parseLine} = require('./parser');
const args=process.argv.slice(2), apply=args.includes('--apply'), idx=args.indexOf('--project');
const projectId=idx>=0?args[idx+1]:process.env.GCLOUD_PROJECT;
if (!projectId || projectId.startsWith('--')) throw Error('대상 프로젝트를 지정하세요: node functions/reprocess.cjs --project YOUR_PROJECT_ID [--apply]');
initializeApp({credential:applicationDefault(),projectId});
const db=getFirestore();
async function main(){
 let cursor, total=0,rejected=0;const levels={INFO:0,WARNING:0,CRITICAL:0};
 while(true){
  let query=db.collection('raw_telematics_logs').orderBy(FieldPath.documentId()).limit(200);
  if(cursor)query=query.startAfter(cursor);
  const snap=await query.get();if(snap.empty)break;
  const batch=db.batch();
  for(const doc of snap.docs){
   const raw=doc.data();
   const receivedAt=raw.receivedAt?.toMillis?.() ?? (Number.isFinite(raw.receivedAt)?raw.receivedAt:doc.createTime.toMillis());
   let log;try{log=parseLine(raw.raw,{...raw,receivedAt});}catch(error){rejected++;if(apply)batch.update(doc.ref,{status:'rejected',parseError:error.message});continue;}levels[log.level]++;total++;
   if(apply){batch.set(db.collection('telematics_logs').doc(doc.id),{...log,timestamp:Timestamp.fromMillis(log.timestamp),receivedAt:Timestamp.fromMillis(log.receivedAt),rawLogId:doc.id,uploadedBy:raw.uploadedBy || 'system',processedAt:FieldValue.serverTimestamp()},{merge:true});batch.update(doc.ref,{status:log.parseStatus==='ok'?'processed':'warning',warnings:log.warnings,processedAt:FieldValue.serverTimestamp()});}
  }
  if(apply)await batch.commit();cursor=snap.docs.at(-1);
 }
 console.log(JSON.stringify({projectId,mode:apply?'applied':'dry-run',total,rejected,levels},null,2));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});

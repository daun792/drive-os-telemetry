'use strict';
const {onDocumentCreated} = require('firebase-functions/v2/firestore');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore,Timestamp,FieldValue} = require('firebase-admin/firestore');
const {parseLine} = require('./parser');
initializeApp();
// GMS 중계 함수 (F305). initializeApp 이후에 불러옵니다.
exports.gmsChat=require('./gms').gmsChat;
const db=getFirestore();
exports.normalizeTelematicsLog=onDocumentCreated({document:'raw_telematics_logs/{logId}',region:'asia-northeast3',retry:true},async event=>{
 if(!event.data)return;
 const raw=event.data.data(),output=db.collection('telematics_logs').doc(event.params.logId);
 let normalized;
 try{normalized=parseLine(raw.raw,{...raw,receivedAt:Number.isFinite(raw.receivedAt)?raw.receivedAt:event.data.createTime.toMillis()});}
 catch(error){await event.data.ref.update({status:'rejected',parseError:error.message,processedAt:FieldValue.serverTimestamp()});return;}
 // A deterministic output ID and atomic transaction make at-least-once delivery safe.
 await db.runTransaction(async tx=>{
  const existing=await tx.get(output);
  if(existing.exists)return;
  tx.create(output,{...normalized,timestamp:Timestamp.fromMillis(normalized.timestamp),receivedAt:Timestamp.fromMillis(normalized.receivedAt),rawLogId:event.params.logId,uploadedBy:raw.uploadedBy || 'system',processedAt:FieldValue.serverTimestamp()});
  tx.update(event.data.ref,{status:normalized.parseStatus==='ok'?'processed':'warning',warnings:normalized.warnings,processedAt:FieldValue.serverTimestamp()});
 });
});

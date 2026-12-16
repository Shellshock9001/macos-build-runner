import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import {FlutterDebugSession} from './session.mjs';

function fixture(){
  const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.kill=()=>{};
  const sent=[];child.stdin.on('data',b=>sent.push(JSON.parse(String(b))[0]));
  const session=new FlutterDebugSession({project:'.',device:'phone',spawnProcess:()=>child});
  const emit=x=>child.stdout.write(JSON.stringify([x])+'\n');
  emit({event:'app.start',params:{appId:'app',deviceId:'phone',mode:'debug',launchMode:'run'}});
  emit({event:'app.started',params:{appId:'app'}});
  return {session,sent,emit,child};
}
test('hot reload uses exact provider app id; completion requires provider success',async()=>{
  const {session,sent,emit,child}=fixture();await session.waitReady();
  const pending=session.reload();assert.equal(sent[0].method,'app.restart');assert.deepEqual(sent[0].params,{appId:'app',fullRestart:false,reason:'manual',debounce:false});
  await assert.rejects(session.reload());emit({id:sent[0].id,result:{code:0,message:'ok'}});assert.equal((await pending).providerCode,0);
  const failed=session.reload();emit({id:sent[1].id,result:{code:1,message:'rejected'}});await assert.rejects(failed);
  const corrected=session.reload();emit({id:sent[2].id,result:{code:0,message:'ok'}});assert.equal((await corrected).providerCode,0);
  child.emit('close',0);await assert.rejects(session.reload());
});

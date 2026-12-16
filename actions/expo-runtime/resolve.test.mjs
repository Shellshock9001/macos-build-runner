import test from 'node:test';
import assert from 'node:assert/strict';
import {compareRuntime} from './resolve.mjs';
test('fingerprint comparison does not claim compatibility without observed fingerprint inputs and a binary runtime',()=>{
  const record={runtimeVersion:'abc',fingerprintSources:[{hash:'one'}]};
  assert.equal(compareRuntime(record,'abc').comparison,'match');
  assert.equal(compareRuntime(record,'def').comparison,'mismatch');
  assert.equal(compareRuntime(record,'').comparison,'not-established');
  assert.equal(compareRuntime({runtimeVersion:'1.0'},'1.0').comparison,'not-established');
  assert.throws(()=>compareRuntime({runtimeVersion:null},'abc'));
});

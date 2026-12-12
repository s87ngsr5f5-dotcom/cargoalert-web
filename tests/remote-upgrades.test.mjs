import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dualHold} from '../dist/dual-hold.mjs';
// Browser/UI assertions moved to e2e/remote-history.spec.mjs.
test('independent deadlines, sign, threshold equality, fault and mode reset',()=>{
 const h=dualHold();
 assert.equal(h.sample([-3,2.99],3,800,0).next,800);
 assert.equal(h.sample([-3,3],3,800,500).next,300);
 assert.deepEqual(h.sample([-3,3],3,800,800).waiting,[false,true]);
 assert.equal(h.sample([5,5],5,1200,900).next,1200);
 assert.equal(h.sample([null,5],5,1200,1600).next,500);
 assert.deepEqual(h.sample([5,5],5,1200,2100).waiting,[true,false]);
 h.reset();
 assert.equal(h.sample([5,5],5,1200,2200).next,1200);
});

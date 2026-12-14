// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {distribution,summarizePhase} from '../tools/verify/ad1-baseline-stats.mjs';
test('nearest rank quantiles and empty samples',()=>{
  assert.deepEqual(distribution([4,1,3,2]),{n:4,p50:2,p95:4,p99:4,max:4});
  assert.equal(distribution([]).p95,null);assert.throws(()=>distribution([NaN]));
});
test('baseline requires all independent reads and successful attempts',()=>{
  const ok={ok:true,observeMs:20,bridgeMs:[8,9]};
  assert(summarizePhase([ok,ok],2,2).qualified);
  assert(!summarizePhase([ok],2,2).qualified);
  assert(!summarizePhase([ok,{...ok,ok:false}],2,2).qualified);
  assert(!summarizePhase([ok,{...ok,bridgeMs:[8]}],2,2).qualified);
});

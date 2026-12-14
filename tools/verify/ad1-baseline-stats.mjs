// SPDX-License-Identifier: GPL-3.0-only
export function distribution(values){
  if(!values.every(x=>Number.isFinite(x)&&x>=0))throw Error('invalid timing');
  const a=[...values].sort((a,b)=>a-b);
  if(!a.length)return {n:0,p50:null,p95:null,p99:null,max:null};
  const q=p=>a[Math.ceil(a.length*p)-1];
  return {n:a.length,p50:q(.5),p95:q(.95),p99:q(.99),max:a.at(-1)};
}
export function summarizePhase(rows,count,expected){
  const valid=rows.filter(r=>r.ok===true&&r.bridgeMs.length===count);
  return {expected,attempts:rows.length,passed:valid.length,nativeCalls:rows.reduce((n,r)=>n+r.bridgeMs.length,0),
    qualified:rows.length===expected&&valid.length===expected,observeMs:distribution(valid.map(r=>r.observeMs)),
    bridgeMs:distribution(valid.flatMap(r=>r.bridgeMs)),bridgeSumMs:distribution(valid.map(r=>r.bridgeMs.reduce((a,b)=>a+b,0)))};
}

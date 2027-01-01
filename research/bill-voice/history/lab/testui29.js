const fs=require('fs'),assert=require('assert'),elements={};
function element(){return {style:{},setAttribute(n,v){this[n]=v},append(){}}}
const document={getElementById(i){return elements[i]??=element()},createElement:element,addEventListener(){}}
const requestAnimationFrame=()=>{};
class AudioContext{
 currentTime=0;
 resume(){return Promise.resolve()}
 createBuffer(n,s,r){let arr=Array.from({length:n},()=>new Float32Array(s));return {getChannelData(k){return arr[k]}}}
 createGain(){return {gain:{setTargetAtTime(v){this.value=v}},connect(){},disconnect(){}}}
 createBufferSource(){return {connect(){},disconnect(){},stop(){},start(){}}}
}
document.getElementById("data").textContent=fs.readFileSync('entries29.json','utf8');
eval(fs.readFileSync('ui29.js','utf8')+`
$('loop').checked=true;$('play').onclick();assert(active);$('part').onclick();assert(short);ctx.currentTime+=2;assert(time()>=1.08&&time()<=2.89);
for(let j=0;j<15;j++){
 clips[j].onclick();assert(active);assert.equal(Math.round(dur()*48000),buffers[0].getChannelData(0).length);
 for(let i=0;i<5;i++){
 versions[i].onclick();assert(nodes[i].g.gain.value===1);
 if(i>0&&i<4){
  const n=['','mask','soft','strong'][i],a=fs.readFileSync('deliver29/'+n+'/0'+(51+j)+'-'+n+'.wav').subarray(44);
  const x=buffers[i].getChannelData(0);assert.equal(a.length,2*x.length);
  for(let k=0;k<x.length;k++){assert.equal(x[k]*32768,a.readInt16LE(k*2))}
  $('remove').onclick();assert(nodes[i+4].g.gain.value===1);
 }
 }
 $('match').checked=true;choose(2);assert(nodes[2].g.gain.value>1);$('match').checked=false;
}
halt();console.log("15 clips, 45 WAVs, versions and residuals OK")
`)

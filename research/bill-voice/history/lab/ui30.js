'use strict';
const $=id=>document.getElementById(id),rows=JSON.parse($('data').textContent);
const names=['Центр','№29','Пространство','Один тон','Максимум'],tips=['Полусумма левого и правого каналов.','Усиленная обработка прошлого теста. Это точка отсчёта для новых вариантов.','Сильнее приглушает хвосты, фоновый звук и области с большой разностью каналов.','Отслеживает основной тон и усредняет соседние периоды. Сила зависит от разницы каналов.','Дополнительно подавляет звук между гармониками. Возможны потеря согласных и искусственный тембр.'];
let ctx,track=0,mode=1,last=1,res=false,short=false,pos=0,epoch=0,active=false,nodes=[],buffers,decoded=-1;
const row=()=>rows[track],dur=()=>row().data.length*.75/10/48000,lo=()=>short?1.04:0,hi=()=>short?1.95:dur();
const fmt=(x,n=2)=>Number(x).toFixed(n).replace('.',',');
function tag(el,yes){el.setAttribute('aria-pressed',String(yes))}
function btn(group,label,fn){let b=document.createElement('button');b.textContent=label;b.onclick=fn;$(group).append(b);return b}
const clips=rows.map((r,j)=>btn('clips',r.id,()=>pick(j))),versions=names.map((n,j)=>btn('versions',(j+1)+' · '+n,()=>choose(j)));
function decode(){
 if(decoded===track)return;
 let raw=atob(row().data),pcm=new Int16Array(Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer),n=pcm.length/5;
 buffers=Array.from({length:9},(_,i)=>ctx.createBuffer(1,n,48000));
 let a=buffers.map(b=>b.getChannelData(0));
 for(let i=0,k=0;i<n;i++,k+=5){
  for(let j=0;j<5;j++){a[j][i]=pcm[k+j]/32768;if(j>0)a[j+4][i]=a[0][i]-a[j][i]}
 }
 decoded=track
}
function gain(){
 let k=res?last+4:mode,amount=!res&&k<5&&$('match').checked?10**(-row().stats[k][1]/20):1;
 nodes.forEach(({g},i)=>g.gain.setTargetAtTime(i===k?amount:0,ctx.currentTime,.004))
}
function time(){
 if(!active)return pos;
 let t=Math.max(lo(),ctx.currentTime-epoch);
 return $('loop').checked?lo()+Math.max(0,t-lo())%(hi()-lo()):Math.min(t,hi())
}
function halt(){
 if(active)pos=time();
 active=false;
 for(let {s,g} of nodes){s.stop();s.disconnect();g.disconnect()}
 nodes=[];$('play').textContent='Слушать'
}
function play(){
 try{
 if(active)halt();
 ctx??=new AudioContext();ctx.resume().catch(e=>$('status').textContent=e.message);
 decode();if(pos>=hi()-.0001||pos<lo())pos=lo();
 const at=ctx.currentTime+.012;epoch=at-pos;
 nodes=buffers.map(b=>{
  let s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=b;s.loop=$('loop').checked;s.loopStart=lo();s.loopEnd=hi();g.gain.value=0;
  s.connect(g);g.connect(ctx.destination);
  if(s.loop)s.start(at,pos);else s.start(at,pos,hi()-pos);
  return {s,g}
 });
 active=true;gain();$('play').textContent='Пауза'
 }catch(e){halt();$('status').textContent='Не удалось запустить звук. '+e.message}
}
function display(){
 clips.forEach((v,i)=>tag(v,i===track));versions.forEach((v,i)=>tag(v,!res&&mode===i));
 tag($('remove'),res);tag($('part'),short);$('part').hidden=track!==0;
 $('text').textContent=row().text;$('id').textContent=row().ep+'  /  №'+row().id+'  /  '+fmt(dur())+' с';
 let k=res?last:mode,st=row().stats[k];
 $('explain').textContent=res?'Вычтено из центра в режиме «'+names[last]+'». Слышны и отражения, и затронутые части речи.':tips[mode];
 $('caption').textContent='Спектрограмма · '+names[k]+(res?' (после обработки)':'');
 $('image').src='data:image/png;base64,'+row().fig[k];
 $('stat').textContent='Отношение энергии между гармониками к энергии на гармониках   ·   '+fmt(st[3],1)+' дБ'+(k?'   /   Изменение к центру   '+fmt(st[3]-row().stats[0][3],1)+' дБ':'');
 $('seek').max=dur();gain()
}
function choose(j){mode=j;res=false;if(j>0&&j<5)last=j;display()}
function pick(j){let on=active;halt();track=j;short=false;pos=0;display();if(on)play()}
function jump(t,run){halt();if(t<lo()||t>hi()){short=false;display()}pos=t;if(run)play()}
$('remove').onclick=()=>{res=!res;mode=last;display()};
$('play').onclick=()=>active?halt():play();
$('start').onclick=()=>jump(lo(),true);
$('part').onclick=()=>{halt();short=!short;pos=lo();display();play()};
$('match').onchange=gain;
$('loop').onchange=()=>{if(active){halt();play()}};
$('plot').onclick=e=>{let b=$('plot').getBoundingClientRect();jump((e.clientX-b.left)/b.width*dur(),active)};
$('seek').oninput=e=>jump(Number(e.target.value),active);
document.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.altKey||e.metaKey||e.repeat)return;
 if(e.code==='Space'&&e.target.type!=='checkbox'){e.preventDefault();$('play').onclick()}
 if(/^[1-5]$/.test(e.key))choose(Number(e.key)-1)
});
function draw(){
 let t=time();if(active&&!$('loop').checked&&t>=hi()){halt();pos=lo();t=pos}
 $('bar').style.left=100*t/dur()+'%';$('time').textContent=fmt(t)+' / '+fmt(dur())+' с';$('seek').value=t;
 requestAnimationFrame(draw)
}
display();draw();

let E={};function elem(){return {replaceChildren(){this.c=[]},append(...x){this.c.push(...x)},pause(){this.paused=true},play(){this.paused=false;return Promise.resolve()}}}
const document={getElementById(i){return E[i]??=elem()},createElement:elem}
eval(require('fs').readFileSync('j28.js','utf8')+`
let cnt=0;for(let x=0;x<data.length;x++){$('numbers').c[x].onclick(); for(let v=0;v<row().items.length;v++){$('versions').c[v].onclick(); if(a.src.split(',')[1]!==row().items[v].a||$('save').href!==a.src)throw Error('wrong wav');cnt++}}console.log(cnt)
`)

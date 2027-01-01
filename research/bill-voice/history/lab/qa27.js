let E={};function elem(){return {children:[],append(a){this.children.push(a)},pause(){},getContext(){return new Proxy({},{get:()=>()=>{}})}}}
const document={getElementById(i){return E[i]??=elem()},createElement:elem}
eval(require('fs').readFileSync('j27.js','utf8')+`
let cnt=0;for(let i=0;i<51;i++){$('list').children[i].onclick();if($('sound').src.split(',')[1]!==data[i].a)throw Error('wrong wav');cnt++}
console.log(cnt,$('readout').textContent)
`)

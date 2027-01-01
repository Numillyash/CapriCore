from pathlib import Path
src=Path('ui29.js').read_text()
i=src.index('const names');j=src.index('let ctx')
src=src[:i]+"""const names=['Центр','№29','Пространство','Один тон','Максимум'],tips=['Полусумма левого и правого каналов.','Усиленная обработка прошлого теста. Это точка отсчёта для новых вариантов.','Сильнее приглушает хвосты, фоновый звук и области с большой разностью каналов.','Отслеживает основной тон и усредняет соседние периоды. Сила зависит от разницы каналов.','Дополнительно подавляет звук между гармониками. Возможны потеря согласных и искусственный тембр.'];
"""+src[j:]
src=src.replace('mode=0,last=1','mode=1,last=1').replace('length:8','length:9').replace('i===4?2:1','1').replace(',right=buffers[4].getChannelData(1)','')
i=src.index('  a[4]');j=src.index('\n }\n decoded',i)
src=src[:i]+"""  for(let j=0;j<5;j++){a[j][i]=pcm[k+j]/32768;if(j>0)a[j+4][i]=a[0][i]-a[j][i]}"""+src[j:]
src=src.replace('k<4','k<5').replace('mode===4?0:mode','mode').replace('j<4','j<5').replace("mode===4?' (из стерео)':''","''")
i=src.index(" $('stat')");j=src.index(" $('seek').max",i)
src=src[:i]+""" $('stat').textContent='Отношение энергии между гармониками к энергии на гармониках   ·   '+fmt(st[3],1)+' дБ'+(k?'   /   Изменение к центру   '+fmt(st[3]-row().stats[0][3],1)+' дБ':'');
"""+src[j:]
src=src.replace('1.08:0','1.04:0').replace('2.89:dur()','1.95:dur()').replace('$(\'play\').textContent=\'Пауза\'',"""$('play').textContent='Пауза'""")
src=src.replace("if(active)halt();","if(active)halt();").replace('let t=ctx.currentTime-epoch;', 'let t=Math.max(lo(),ctx.currentTime-epoch);')
Path('ui30.js').write_text(src)

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

// Render independently at final resolution. Use the same font for measuring and drawing.
async function typeset(page, square, record, config) {
  const png = await page.evaluate(async ({title, config, square}) => {
    const canvas = document.createElement('canvas');
    const w = square ? 640 : 1175, h = square ? 640 : 500;
    canvas.width = 2*w; canvas.height = 2*h;
    const ctx = canvas.getContext('2d');
    ctx.scale(2,2);
    const bg = ctx.createRadialGradient(w,h,0,w,h,w);
    bg.addColorStop(0,'#147256'); bg.addColorStop(.5,'#0b3327'); bg.addColorStop(1,'#081812');
    ctx.fillStyle=bg; ctx.fillRect(0,0,w,h);
    for(let i=0;i<32;i++){
      ctx.beginPath();
      ctx.moveTo(w*.4,h*1.2+i*7);
      ctx.bezierCurveTo(w*.92,h*.88-i*4,w*.88,h*1.1-i*3,w+5+i*6,-40);
      ctx.strokeStyle='rgba(189,244,43,'+(.05+.17*Math.sin(i/32*Math.PI)**4)+')';
      ctx.stroke();
    }
    await document.fonts.ready;
    const pad=Math.round(w*.07), max=w-pad*2, lime='#c4fa49';
    ctx.textBaseline='middle';
    function font(n,weight){
      ctx.font=weight+' '+n+'px "PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
    }
    function label(text,y,accent){
      const inset=accent?40:0;
      for(let n=accent?26:24;n>=16;n--){
        font(n,600);
        if(ctx.measureText(text).width>max-inset)continue;
        ctx.fillStyle=accent?lime:'#cfe4d9';
        if(accent)ctx.fillRect(pad,y-3,26,5);
        ctx.fillText(text,pad+inset,y);
        return;
      }
      throw Error('封面辅助信息过长，请精简期数、副标题或提供定制封面。');
    }
    const brand=config.brand||'AI行动π';
    const parts=title.split('｜');
    const split=parts.length===2 && parts[0].startsWith(brand) && parts[1].trim();
    const heading=split?parts[0]:[brand,config.edition].filter(Boolean).join('  ·  ');
    label(heading+(config.demo?' · 演示':''),h*.14,true);
    label(config.subtitle||'',h*.86,false);
    const rows=split?[parts[1].trim()]:(config.title_lines||[title]);
    const options=[rows];
    // Keep short phrases intact at a comma, instead of leaving a lone final character.
    if(rows.length===1){
      const at=rows[0].search(/[，：？。！]/);
      if(at>=1 && at<rows[0].length-3)options.push([rows[0].slice(0,at+1),rows[0].slice(at+1)]);
    }
    let best=null;
    for(const lines of options){
      for(let n=square?88:104;n>=34;n-=2){
        if(lines.length*n*1.24>h*.54)continue;
        font(n,800);
        if(lines.every(line=>ctx.measureText(line).width<=max)){
          if(!best||n>best.n)best={n,lines};
          break;
        }
      }
    }
    if(!best)throw Error('封面标题过长，请在 title_lines 指定自然分行或提供定制封面。');
    const {n,lines}=best;
    font(n,800);
    lines.forEach((text,i)=>{
      ctx.fillStyle=lines.length>1 && i===lines.length-1?lime:'#f4f8f3';
      ctx.fillText(text,pad,h*.5+(i-(lines.length-1)/2)*n*1.24);
    });
    return canvas.toDataURL('image/png').split(',')[1];
  },{title:record.title,config,square});
  return Buffer.from(png,'base64');
}

module.exports = async function checkCovers(context,base,record,config){
  if(config.covers===false)return {};
  assert(record.cover_files?.wide && record.cover_files?.square,'请使用新版重新构建封面');
  const page=await context.newPage(), result={};
  try{
    for(const [key,name] of Object.entries(record.cover_files)){
      const target=path.join(base,name),square=key==='square';
      if(config.covers==='auto'){
        const bytes=await typeset(page,square,record,config);
        fs.mkdirSync(path.dirname(target),{recursive:true});
        if(fs.existsSync(target)){
          assert(fs.readFileSync(target).equals(bytes),'封面已变更，保留原件，请另建版本');
        }else fs.writeFileSync(target,bytes,{flag:'wx'});
      }
      const data=fs.readFileSync(target);
      const [width,height]=await page.evaluate(async src=>{
        const img=new Image();img.src=src;await img.decode();
        return [img.naturalWidth,img.naturalHeight];
      },'data:image/png;base64,'+data.toString('base64'));
      assert(height>0 && Math.abs(width/height-(square?1:2.35))<.01,name+' 尺寸比例错误');
      result[key]={name,width,height,sha256:createHash('sha256').update(data).digest('hex')};
    }
    return result;
  }finally{await page.close();}
};

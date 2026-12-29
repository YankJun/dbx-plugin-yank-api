'use strict'

async function wordDocument(plan) {
  const {Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,Footer,PageNumber,
    HeadingLevel,Bookmark,InternalHyperlink}=docx
  const font={ascii:'Times New Roman',hAnsi:'Times New Roman',eastAsia:'宋体'}
  const run=(text,options={})=>new TextRun({font,size:24,color:'202830',...options,
    text:text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')})
  const line=(text,options={},style={})=>new Paragraph({spacing:{after:120,line:264},...options,children:[run(text,style)]})
  const heading=(text,level,anchor)=> {
    const title=run(text,{size:level===1?30:26,bold:true,color:'000000'})
    return new Paragraph({heading:HeadingLevel['HEADING_'+level],keepNext:true,spacing:{before:240,after:120},
      children:[anchor?new Bookmark({id:anchor,children:[title]}):title]})
  }
  function table(rows) {
    const widths=[1750,4850,2760]
    const border={style:'single',size:4,color:'CCD6DA'}
    return new Table({width:{size:9360,type:'dxa'},columnWidths:widths,layout:'fixed',
      borders:{top:border,bottom:border,left:border,right:border,insideHorizontal:border,insideVertical:border},
      margins:{top:60,bottom:60,left:100,right:100},
      rows:[['位置','字段','类型'],...rows].map((row,i)=>new TableRow({tableHeader:i===0,cantSplit:true,
        children:row.map((text,j)=>new TableCell({width:{size:widths[j],type:'dxa'},
          shading:{fill:i?'FFFFFF':'E6F1EF'},children:[
            line(text,{spacing:{after:0,line:264},keepNext:i===0,wordWrap:true},{size:22,bold:i===0})
          ]}))
      }))
    })
  }
  const pages=[
    line(plan.name,{heading:HeadingLevel.TITLE,spacing:{before:1440,after:160}},{size:38,bold:true,color:'000000'}),
    line('接口文档',{spacing:{after:360}},{size:32,bold:true}),
    line(plan.folders.length+' 个目录    /    '+plan.count+' 个接口    /    '+new Date().toLocaleDateString('zh-CN')),
    line(documentNote,{}, {size:22,color:'495962'}),
    heading('接口目录',1)
  ]
  plan.folders.forEach(({names,items},i)=>{
    pages.push(new Paragraph({spacing:{after:80},indent:{left:(names.length-1)*360},children:[
      new InternalHyperlink({anchor:'folder'+i,children:[
        run(names.at(-1)+'  （'+items.length+'）',{color:'146857',bold:names.length===1})
      ]})
    ]}))
  })
  plan.folders.forEach(({names,items},i)=>{
    const title=heading(names.at(-1),names.length,'folder'+i)
    if (!i) pages.push(new Paragraph({pageBreakBefore:true,spacing:{after:0},children:[]}))
    pages.push(title)
    if (!items.length) pages.push(line('本级无接口。'))
    for (const r of items) {
      const rows=documentRows(r)
      pages.push(heading(r.name,names.length+1),
        line(r.method+'   '+r.path,{keepNext:true,wordWrap:true},{bold:true,color:'146857'}),
        line('鉴权方式为 '+(r.auth||'无')+'。'+(r.body?'请求体格式为 '+r.body.mime+'。':''),
          {keepNext:!!rows.length},{size:22}))
      for (const note of r.notes) pages.push(line(note))
      if (rows.length) pages.push(table(rows))
    }
  })
  const footer=new Footer({children:[new Paragraph({alignment:'right',children:[
    run('接口文档     /     ',{size:20,color:'495962'}),new TextRun({children:[PageNumber.CURRENT],size:20})
  ]})]})
  const page={size:{width:12240,height:15840},margin:{top:1440,bottom:1440,left:1440,right:1440}}
  const file=new Document({creator:'YankAPI',sections:[{properties:{page},footers:{default:footer},children:pages}]})
  return Packer.toArrayBuffer(file)
}

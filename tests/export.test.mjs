import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inflateRawSync} from 'node:zlib'
import vm from 'node:vm'

const ctx=vm.createContext({URLSearchParams,TextEncoder,TextDecoder,Blob,Uint8Array,ArrayBuffer,setTimeout,clearTimeout})
for (const name of ['request','js-yaml.min','docx.umd','export','word']) {
  vm.runInContext(readFileSync(new URL('../ui/'+name+'.js',import.meta.url),'utf8'),ctx)
}
const project={id:'a',name:'订单系统'}
const req={name:'详情',method:'POST',url:'https://hidden:secret@example.com/orders/123456?key=secret&tag=x&tag=y#secret',
  auth:'Basic',secret:'secret',user:'secret',headers:[['Cookie','secret'],['X-App','secret']],
  params:[['old','secret']],type:'JSON',body:'{"items":[{"price":12.52},{"note":"secret"}],"active":true,"secretKey":null}'}
const dirs=[
  {projectId:'b',id:'other',name:'secret',items:[req]},
  {projectId:'a',id:'1',name:'订单',items:[req]},
  {projectId:'a',id:'2',parentId:'1',name:'新增',items:[{...req,name:'创建',url:'{{base}}/orders/{{id}}',type:'表单',form:[['code','secret']]}]},
  {projectId:'a',id:'3',name:'空目录',items:[]}
]
const plan=()=>ctx.projectDocument(project,dirs)
function clean(text) {
  assert.doesNotMatch(text,/secret(?!Key)|example\.com|123456|12\.52|hidden/)
  for (const name of ['订单系统','详情','创建','空目录','price','note','code','old','active']) assert.ok(text.includes(name),name)
}
test('OpenAPI 保留目录、重复路由与字段类型，只处理本项目已保存请求',()=>{
  const original=JSON.stringify(dirs)
  const spec=ctx.openApiDocument(plan())
  assert.equal(spec.openapi,'3.0.3')
  assert.equal(spec.tags.length,3)
  const op=Object.values(spec.paths)[0].post
  assert.equal(op.parameters.find(p=>p.name==='tag').schema.type,'array')
  assert.equal(op.parameters.find(p=>p.in==='path').required,true)
  assert.equal(op['x-yank-variants'][0].summary,'创建')
  const props=op.requestBody.content['application/json'].schema.properties
  assert.equal(props.active.type,'boolean')
  assert.equal(props.items.items.properties.price.type,'number')
  assert.equal(props.items.items.properties.note.type,'string')
  assert.equal(JSON.stringify(dirs),original)
  clean(JSON.stringify(spec))
  const yaml=ctx.jsyaml.dump(spec,{noRefs:true})
  clean(yaml)
  assert.equal(JSON.stringify(ctx.jsyaml.load(yaml)),JSON.stringify(spec))
})
test('Markdown 逐条列出同路径请求，转义标题和字段，缺少地址与无效 JSON 给出提示',()=>{
  clean(ctx.markdownDocument(plan()))
  const item={...req,name:'<script>|字段',url:'',body:'secret'}
  const data=ctx.projectDocument(project,[{...dirs[1],items:[item]}])
  const md=ctx.markdownDocument(data)
  assert.doesNotMatch(md,/<script>|secret/)
  assert.match(md,/地址未填写/)
  assert.match(md,/JSON/)
  assert.equal(ctx.openApiDocument(data)['x-yank-unresolved'].length,1)
})

// 直接核查生成包里的正文，避免只根据扩展名判断文件类型。
function documentXml(buf) {
  for (let i=buf.readUInt32LE(buf.length-6);buf.readUInt32LE(i)===0x02014b50;) {
    const n=buf.readUInt16LE(i+28)
    if (buf.toString('utf8',i+46,i+46+n)==='word/document.xml') {
      const local=buf.readUInt32LE(i+42)
      const start=local+30+buf.readUInt16LE(local+26)+buf.readUInt16LE(local+28)
      const file=buf.subarray(start,start+buf.readUInt32LE(i+20))
      return (buf.readUInt16LE(i+10)===8?inflateRawSync(file):file).toString()
    }
    i+=46+n+buf.readUInt16LE(i+30)+buf.readUInt16LE(i+32)
  }
  throw Error('缺少 Word 正文')
}
test('Word 生成真实 DOCX，包含目录、原生标题和字段表格',async()=>{
  const body=documentXml(Buffer.from(await ctx.wordDocument(plan())))
  clean(body)
  assert.match(body,/w:tbl>/)
  assert.match(body,/Heading1/)
  assert.match(body,/接口目录/)
})

test('DBX 按宿主要求分块保存，取消和写入失败不提交文件',async()=>{
  const chunks=[]
  let saved=0,cancelled=0
  const api={
    beginSave:async({name})=>{
      assert.equal(name,'订单系统-接口文档.json')
      return {handleId:'file',chunkBytes:43}
    },
    write:async(id,offset,chunk)=>{
      assert.equal(id,'file')
      assert.equal(offset,chunks.length*43)
      assert.ok(chunk.length<=43)
      chunks.push(chunk)
      return {written:chunk.length}
    },
    finish:async()=>saved++,
    cancel:async()=>cancelled++
  }
  ctx.window={dbxPlugin:{capabilities:{fileTransfer:{beginSave:true}},fileTransfer:api}}
  assert.equal(await ctx.exportDocument(plan(),'JSON'),true)
  clean(Buffer.concat(chunks).toString())
  api.write=async()=>({written:0})
  await assert.rejects(ctx.exportDocument(plan(),'JSON'),/写入不完整/)
  api.beginSave=async()=>null
  assert.equal(await ctx.exportDocument(plan(),'JSON'),false)
  assert.equal(saved,1)
  assert.equal(cancelled,1)
})

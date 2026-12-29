import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'

const source = readFileSync(new URL('../ui/request.js',import.meta.url),'utf8')
const {responseImage}=vm.runInNewContext(source+'\n;({responseImage})',{btoa,atob,TextEncoder})

test('图片响应识别类型和文件签名，二进制响应不重复编码',()=>{
  const body='iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
  const image=responseImage({binary:true,body,headers:{'Content-Type':['application/octet-stream']}})
  assert.equal(image.mime,'image/png')
  assert.equal(image.base64,body)
  assert.equal(responseImage({binary:true,body:'YWJj',headers:{'content-type':['IMAGE/WEBP; charset=binary']}}).mime,'image/webp')
  assert.equal(responseImage({binary:true,body:'JVBERi0x',headers:{}}),null)
  assert.equal(responseImage({body:'{"url":"test.png"}',headers:{}}),null)
})
test('SVG 按 UTF-8 原文编码，截断和空图片不提供残缺的 Base64',()=>{
  const body='<svg><title>示意图</title></svg>'
  const headers={'Content-Type':['image/svg+xml; charset=utf-8']}
  assert.equal(responseImage({body,headers}).base64,Buffer.from(body).toString('base64'))
  assert.equal(responseImage({body,headers,truncated:true}).base64,'')
  assert.equal(responseImage({body:'',headers}),null)
})
const {prepare,parseCurl,toCurl,fresh,queryRows,withQuery,openRequest,quickHeader,tabSession,restoreSession} =
  vm.runInNewContext(source+'\n;({prepare,parseCurl,toCurl,fresh,queryRows,withQuery,openRequest,quickHeader,tabSession,restoreSession})',{URLSearchParams,btoa})

test('重开时恢复多个请求的输入和当前标签，排除响应和运行状态',()=>{
  const r={...fresh(),name:'草稿',method:'POST',url:'{{base}}/p?id=7',type:'JSON',body:'{"x":',
    headers:[['X-Token','test-token']],form:[['a','1']],auth:'Basic',user:'A',secret:'test-pass',timeout:42,follow:false}
  const a={r,edit:'请求体',view:'响应头',dirty:true,result:{body:'不保存'},token:'运行中',error:'上次错误'}
  const b={r:{...fresh(),auth:'Bearer',secret:'test-bearer'},edit:'鉴权',view:'原文',dirty:true}
  const text=JSON.stringify(tabSession([a,b],b))
  assert.doesNotMatch(text,/不保存|运行中|上次错误/)
  const restored=restoreSession(JSON.parse(text),[])
  assert.equal(restored.tabs.length,2)
  assert.equal(restored.current,restored.tabs[1])
  assert.equal(restored.current.r.secret,'test-bearer')
  assert.equal(restored.tabs[0].edit,'请求体')
  assert.equal(restored.tabs[0].view,'响应头')
  assert.equal(restored.tabs[0].dirty,true)
  assert.deepEqual(JSON.parse(JSON.stringify(restored.tabs[0].r)),JSON.parse(JSON.stringify(r)))
})
test('收藏只存引用，修改后的草稿独立恢复，关闭后不再出现',()=>{
  const r={...fresh(),id:'one',url:'https://example.com',headers:[['X-Test','old']]}
  const groups=[{items:[r]}]
  const saved={r,edit:'请求头',view:'原文',dirty:false}
  const initial=tabSession([saved],saved)
  assert.equal(initial.tabs[0].id,'one')
  assert.equal(initial.tabs[0].request,undefined)
  const t=restoreSession(initial,groups).current
  t.r.headers[0][1]='new'
  t.dirty=true
  const draft=restoreSession(tabSession([t],t),groups)
  assert.equal(draft.current.r.headers[0][1],'new')
  assert.equal(r.headers[0][1],'old')
  assert.equal(restoreSession(tabSession([],null),groups).tabs.length,0)
})
test('旧工作区和已失效的收藏引用均能安全打开',()=>{
  assert.equal(restoreSession(undefined,[]).tabs.length,0)
  const session={active:0,tabs:[{id:'removed'},{request:fresh()}]}
  const restored=restoreSession(session,[])
  assert.equal(restored.tabs.length,1)
  assert.equal(restored.current,restored.tabs[0])
})

test('地址和参数双向更新，保留重复键、空值和片段',()=>{
  const url='{{base}}/search?q=a+b&q=%E4%B8%AD&empty=#part?x=1'
  const rows=queryRows(url)
  assert.deepEqual(Array.from(rows, row=>Array.from(row)),[['q','a b'],['q','中'],['empty','']])
  rows[0][1]='a&b +#'
  assert.equal(withQuery(url,rows),'{{base}}/search?q=a%26b+%2B%23&q=%E4%B8%AD&empty=#part?x=1')
  assert.equal(withQuery(url,[]),'{{base}}/search#part?x=1')
  assert.equal(queryRows('https://example.org/#part?a=b').length,0)
})
test('旧集合合并一次，变量按查询值编码，保存重开与 cURL 导出不重复',()=>{
  const old={...fresh(),url:'{{host}}/p?a=0#foo',params:[['a','{{value}}'],['b','+']]}
  const r=openRequest(old)
  assert.equal(r.url,'{{host}}/p?a=0&a={{value}}&b=%2B#foo')
  assert.equal(old.params.length,2)
  const p=prepare(openRequest(r),{host:'http://localhost',value:'x&y=#'})
  assert.equal(p.url,'http://localhost/p?a=0&a=x%26y%3D%23&b=%2B')
  assert.equal(prepare(openRequest(parseCurl(toCurl(p))),{}).url,p.url)
})
test('常用头忽略大小写，同名时保留自定义值',()=>{
  const rows=[['accept','application/xml']]
  assert.equal(quickHeader(rows,'Accept','application/json'),0)
  assert.equal(rows[0][1],'application/xml')
  assert.equal(quickHeader(rows,'Content-Type','application/json'),1)
  assert.equal(quickHeader(rows,'Content-Type','application/json'),1)
  assert.equal(rows.length,2)
  assert.equal(rows[1][1],'application/json')
})

test('环境、重复参数和表单编码',()=>{
  const r={...fresh(),url:'{{base}}/p?a=0#f',params:[['a','1'],['a','{{v}}']],type:'表单',form:[['q','a b']]}
  const p=prepare(r,{base:'http://localhost',v:'&'})
  assert.equal(p.url,'http://localhost/p?a=0&a=1&a=%26')
  assert.equal(p.body,'q=a+b')
  assert.throws(()=>prepare(r,{}),/缺少环境变量/)
})
test('Basic、Bearer 和重复鉴权',()=>{
  const r={...fresh(),url:'https://example.com',auth:'Basic',user:'A',secret:'{{pass}}'}
  assert.equal(prepare(r,{pass:'密'}).headers[0][1],'Basic '+Buffer.from('A:密').toString('base64'))
  r.auth='Bearer'
  assert.equal(prepare(r,{pass:'abc'}).headers[0][1],'Bearer abc')
  r.headers=[['Authorization','abc']]
  assert.throws(()=>prepare(r,{}),/重复/)
})
test('多行 cURL 的引号及 JSON 往返',()=>{
  const r=parseCurl("curl 'http://localhost/path' \\\n -H 'Content-Type: application/json' --data-raw '{\"q\":\"a b\"}'")
  assert.equal(r.method,'POST')
  assert.equal(r.type,'JSON')
  r.body="it's a test"
  const imported=parseCurl(toCurl(prepare(r,{})))
  assert.equal(imported.body,r.body)
  assert.equal(imported.url,r.url)
})
test('拒绝文件输入和无法解析的命令',()=>{
  assert.throws(()=>parseCurl("curl -d @abc http://localhost"),/文件/)
  assert.throws(()=>parseCurl("curl 'http://localhost"),/引号/)
  assert.throws(()=>parseCurl("curl --bad-option x"),/选项/)
})

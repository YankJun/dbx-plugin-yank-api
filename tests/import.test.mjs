import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'

const source=['js-yaml.min','request','import'].map(name=>
  readFileSync(new URL('../ui/'+name+'.js',import.meta.url),'utf8')).join('\n;\n')
const {parseDocument,prepare}=vm.runInNewContext(source+'\n;({parseDocument,prepare})',{URLSearchParams,btoa,TextEncoder})
const parse=doc=>parseDocument(JSON.stringify(doc))
const first=plan=>plan.groups[0].items[0]

test('OpenAPI 3.1 YAML 路径参数、覆盖、模型引用和继承鉴权',()=>{
  const plan=parseDocument('openapi: 3.1.0\n'+[
    'info: { title: 用户服务 }',
    'servers: [{url: "https://example.org/v1/"}]',
    'security: [{bearer: []}]',
    'components:',
    '  securitySchemes: {bearer: {type: http, scheme: bearer}}',
    '  schemas:',
    '    User:',
    '      type: object',
    '      properties:',
    '        name: {type: string, example: 小明}',
    '        id: {type: integer, readOnly: true}',
    'paths:',
    '  /users/{id}:',
    '    parameters: [{name: page, in: query, example: 1}]',
    '    post:',
    '      tags: [用户]',
    '      parameters: [{name: page, in: query, example: 2}]',
    '      requestBody:',
    '        content:',
    '          application/json:',
    '            schema: {$ref: "#/components/schemas/User"}'
  ].join('\n'))
  assert.equal(plan.groups[0].name,'用户服务 / 用户')
  const p=prepare(first(plan),{id:'9',token:'a'})
  assert.equal(p.url,'https://example.org/v1/users/9?page=2')
  assert.deepEqual(JSON.parse(p.body),{name:'小明'})
  assert.equal(p.headers.find(([k])=>k==='Authorization')[1],'Bearer a')
})
test('OpenAPI JSON 支持相对地址、示例和外部引用提示',()=>{
  const q={parameters:[{$ref:'file:///unknown'}],requestBody:{content:{'application/json':{example:{ok:false}}}}}
  const plan=parse({openapi:'3.0.3',servers:[{url:'/v2'}],paths:{'/a':{put:q}}})
  assert.equal(plan.variables[0][0],'baseUrl')
  assert.equal(plan.warnings.size,2)
  assert.equal(first(plan).url,'{{baseUrl}}/v2/a')
  assert.equal(JSON.parse(first(plan).body).ok,false)
})
test('Swagger 2 JSON 模型、请求头和根路径',()=>{
  const post={parameters:[{name:'X-Test',in:'header',default:'abc'},{name:'data',in:'body',schema:{$ref:'#/definitions/Body'}}]}
  const r=first(parse({swagger:'2.0',schemes:['http'],host:'localhost:8080',basePath:'/api',
    definitions:{Body:{example:{x:1}}},paths:{'/save':{post}}}))
  assert.equal(r.url,'http://localhost:8080/api/save')
  assert.equal(r.headers[0][1],'abc')
  assert.equal(JSON.parse(r.body).x,1)
})
test('Swagger YAML 表单',()=>{
  const r=first(parseDocument('swagger: "2.0"\nhost: example.org\npaths:\n  /x:\n    post:\n      parameters: [{in: formData, name: a, default: b}]'))
  assert.equal(r.type,'表单')
  assert.equal(r.form[0][1],'b')
})
for (const version of ['2.0','2.1']) test('Postman '+version+' 嵌套集合与变量',()=>{
  const request={method:'POST',url:{raw:'{{base}}/users/:id?old=1',variable:[{key:'id',value:'42'}],
    query:[{key:'off',disabled:true},{key:'q',value:'a b'}]},header:[{key:'X',disabled:true}],
    body:{mode:'urlencoded',urlencoded:[{key:'p',value:'x'}]}}
  const auth={type:'basic',basic:version==='2.0'?{username:'A',password:'B'}:[{key:'username',value:'A'},{key:'password',value:'B'}]}
  const plan=parse({info:{name:'测试',schema:'https://schema.getpostman.com/json/collection/v'+version+'.0/collection.json'},
    variable:[{key:'base',value:'https://example.org'}],auth,event:[{}],item:[
      {name:'A',item:[{name:'B',item:[{request}]}]},{name:'Root',request:'https://example.org'}]})
  assert.equal(plan.count,2)
  assert.equal(plan.groups[0].name,'测试 / A / B')
  assert.equal(plan.warnings.size,1)
  const p=prepare(first(plan),Object.fromEntries(plan.variables))
  assert.equal(p.url,'https://example.org/users/42?q=a+b')
  assert.equal(p.headers[0][1],'Basic QTpC')
  assert.equal(p.body,'p=x')
})
test('Postman 环境跳过禁用变量',()=>{
  const plan=parse({name:'本地',values:[{key:'host',value:'x'},{key:'off',enabled:false}]})
  assert.equal(plan.variables.length,1)
  assert.equal(plan.name,'本地')
})
test('拒绝不相关的 JSON、空规范和循环 YAML',()=>{
  for (const text of ['{}','openapi: 3.0.0\npaths: {}','a: &a [*a]','bad: [']) assert.throws(()=>parseDocument(text))
})
test('Postman 结构化地址保留端口和路径编码，排除非 HTTP 请求',()=>{
  const url={protocol:'http',host:['localhost'],port:'8080',path:['users',':name'],variable:[{key:'name',value:'a/b'}]}
  const plan=parse({info:{name:'Demo'},item:[{request:{url}},{request:'file:///tmp/file'}]})
  assert.equal(plan.count,1)
  assert.equal(first(plan).url,'http://localhost:8080/users/a%2Fb')
})
test('递归模型有界展开',()=>{
  const self={$ref:'#/components/schemas/User'}
  const doc={openapi:'3.0.0',components:{schemas:{User:{properties:{parent:self}}}},
    paths:{'/x':{post:{requestBody:{content:{'application/json':{schema:self}}}}}}}
  const plan=parse(doc)
  assert.ok(first(plan).body.includes('null'))
  assert.ok([...plan.warnings].some(w=>w.includes('递归')))
})

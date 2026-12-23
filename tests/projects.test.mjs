import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'

const source=readFileSync(new URL('../ui/request.js',import.meta.url),'utf8')
const ctx=vm.createContext({URLSearchParams,btoa,TextEncoder})
vm.runInContext(source,ctx)
vm.runInContext(readFileSync(new URL('../ui/import.js',import.meta.url),'utf8'),ctx)

test('子目录只能归属一级目录，同名目录可分属于不同父目录',()=>{
  const a={id:'a',name:'订单'},b={id:'b',name:'账号'},c={id:'c',name:'查询',parentId:'a'}
  const dirs=[c,b,a]
  assert.equal(ctx.folderTree(dirs)[1].children[0],c)
  assert.throws(()=>ctx.validateFolder(dirs,null,'下级','c'),/两层/)
  assert.throws(()=>ctx.validateFolder(dirs,a,'订单','b'),/两层/)
  assert.throws(()=>ctx.validateFolder(dirs,b,'账号','b'),/两层/)
  assert.throws(()=>ctx.validateFolder(dirs,null,'查询','a'),/重复/)
  assert.doesNotThrow(()=>ctx.validateFolder(dirs,null,'查询','b'))
})

test('导入的深层路径压缩为二级目录，标题内斜杠保留，根请求不丢失',()=>{
  const request='https://example.org/'
  const plan=ctx.parseDocument(JSON.stringify({info:{name:'A / B'},item:[
    {name:'接口',item:[{name:'查询',item:[{request}]}]},{request}]}))
  let id=0
  const [root,child]=ctx.importFolders(plan,'project','A / B (2)',()=>String(++id))
  assert.equal(root.name,'A / B (2)')
  assert.equal(child.name,'接口 / 查询')
  assert.equal(child.parentId,root.id)
  assert.equal(child.projectId,'project')
  assert.equal(root.items.length,1)
  assert.equal(child.items.length,1)
})
test('只有按标签分组的接口时仍生成项目内的根目录',()=>{
  const plan=ctx.parseDocument(JSON.stringify({openapi:'3.1.0',info:{title:'示例'},paths:{'/a':{get:{tags:['用户']}}}}))
  let id=0
  const [root,child]=ctx.importFolders(plan,'project',plan.rootName,()=>String(++id))
  assert.equal(root.items.length,0)
  assert.equal(child.parentId,root.id)
  assert.equal(child.name,'用户')
})

test('项目环境覆盖导入默认值，解绑后不使用其他项目的环境',()=>{
  const envs=['a','b','default'].map(id=>({id,rows:[['host',id]]}))
  const folder={defaultsId:'default'}
  const resolve=envId=>ctx.projectVariables(envs,{envId},folder).host
  assert.equal(resolve('a'),'a')
  assert.equal(resolve('b'),'b')
  assert.equal(resolve(''),'default')
  assert.equal(ctx.projectVariables(envs,{envId:''}).host,undefined)
})

test('旧集合、历史、默认环境和草稿迁移后保留原有 ID',()=>{
  const data={selected:'local',groups:[{id:'old',items:[{id:'r'}],defaultsId:'v'}],history:[{id:'r'},{}]}
  const tabs=[{r:{id:'r'}},{r:{url:'{{base}}/users'}}]
  ctx.initProjects(data,tabs)
  ctx.initProjects(data,tabs)
  assert.equal(data.projects.length,1)
  assert.equal(data.projects[0].envId,'local')
  assert.equal(data.groups[0].defaultsId,'v')
  assert.equal(tabs[0].folderId,'old')
  assert.equal(tabs[1].projectId,'default')
  assert.ok(data.history.every(h=>h.projectId==='default'))
})

test('草稿跨会话保留项目和目录，已收藏请求按实际归属恢复',()=>{
  const data={projects:[{id:'a'},{id:'b'}],groups:[{projectId:'b',id:'orders',items:[{id:'r',url:'/'}]}],history:[]}
  const draft={projectId:'a',folderId:'users',r:{url:'/new'},dirty:true}
  const saved={r:{id:'r'},projectId:'a'}
  const restored=ctx.restoreSession(ctx.tabSession([draft,saved],draft),data.groups)
  ctx.initProjects(data,restored.tabs)
  assert.equal(restored.current.projectId,'a')
  assert.equal(restored.current.folderId,'users')
  assert.equal(restored.tabs[1].projectId,'b')
  assert.equal(restored.tabs[1].folderId,'orders')
})

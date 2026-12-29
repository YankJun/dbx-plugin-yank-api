'use strict'
const $ = id => document.getElementById(id)
const el = (tag, cls='', text='') => {
  const n = document.createElement(tag)
  n.className = cls
  n.textContent = text
  return n
}
function button(icon, title, click, text='') {
  const b = el('button')
  b.title = title
  if (icon) b.innerHTML = icons[icon]
  b.append(text)
  b.onclick = click
  return b
}
function input(value, placeholder, change, type='text') {
  const n = el('input')
  Object.assign(n,{type,value,placeholder,autocomplete:'off'})
  n.oninput = () => change(n.value)
  return n
}
function options(n, items, selected, change) {
  n.replaceChildren(...items.map(x => Array.isArray(x) ? new Option(x[1],x[0]) : new Option(x,x)))
  n.value = selected
  n.onchange = () => change(n.value)
  return n
}
function nav(id, items, current, change) {
  $(id).replaceChildren(...items.map(label => {
    const b = button('',label,()=>change(label),label)
    if (label===current) b.className='active'
    return b
  }))
}
let timer
function toast(msg) {
  $('toast').textContent = msg.message || msg
  $('toast').hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => $('toast').hidden=true,3400)
}
function dialog(title, fields, onAccept, warning='', label='确定') {
  document.querySelector('h3').textContent = title
  $('fields').replaceChildren(...fields)
  $('warning').textContent = warning
  $('overlay').hidden = false
  $('confirm').textContent = label
  $('confirm').onclick = () => {
    try {
      if (onAccept()!==false) $('overlay').hidden = true
    } catch(e) { toast(e) }
  }
  fields[0]?.focus()
}
function displayText(title, text, warning='') {
  const area = el('textarea')
  area.value = text
  area.readOnly = true
  dialog(title,[area],()=>{},warning,'关闭')
  area.select()
}
function table(rows, changed, key='参数名') {
  const grid = el('div')
  const draw = () => {
    const head = el('div','row column')
    head.append(el('span','',key),el('span','','值'))
    grid.replaceChildren(head)
    rows.forEach(add)
    add(['',''],rows.length)
  }
  function add(pair,i) {
    const row = el('div','row pair')
    for (const j of [0,1]) row.append(input(pair[j],j?'值':key,v=>{
      pair[j]=v
      if (i===rows.length) {rows.push(pair); add(['',''],i+1)}
      changed()
    }))
    row.append(button('x','移除行',()=>{rows.splice(i,1);draw();changed()}))
    grid.append(row)
  }
  draw()
  return grid
}

const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
const clone = obj => JSON.parse(JSON.stringify(obj))
const data = {groups:[{name:'我的集合',id:'default',items:[]}],envs:[],selected:'',history:[]}
initProjects(data,[])
const tabs = []
const lastTab=new Map()
const project=()=>data.projects.find(p=>p.id===tab?.projectId)||data.projects[0]
const folders=()=>data.groups.filter(g=>g.projectId===project().id)
const folded = new Set()
let tab,revision,sidebar='集合',saving=Promise.resolve()
let queued=false
const invoke = (method, params={},timeoutMs=15000) => window.dbxPlugin.invoke(method,params,{timeoutMs})
function workspaceData() {
  return {...data,session:tabSession(tabs,tab)}
}
function persist() {
  // 立即提交修改。上次写入期间只排队一次，在执行时读取最新的标签内容。
  if (queued) return
  queued=true
  $('state').textContent = '正在保存…'
  saving = saving.then(async()=>{
    queued=false
    if (!revision) throw Error('本地数据不可用，请重新打开插件')
    revision = await invoke('workspace/save',{data:clone(workspaceData()),revision})
    if (!queued) $('state').textContent = tabs.some(t=>t.dirty)?'草稿已缓存':'已保存至本地'
  }).catch(e=>{ $('state').textContent = '未保存 · '+e.message; toast(e) })
}
function cacheDraft() {
  if (revision) persist()
}
function openTab(r=fresh(),dirty=false,folder=groupOf(r.id),projectId=project().id) {
  let t = r.id && tabs.find(t=>t.r.id===r.id)
  if (!t) {
    t={r:openRequest(clone(r)),edit:'参数',view:'响应体',dirty,projectId:folder?.projectId||projectId,folderId:folder?.id}
    tabs.push(t)
  }
  tab=t
  document.body.classList.remove('open')
  render()
  cacheDraft()
}
function closeTab(t) {
  if (t.token) return toast('请先取消正在发送的请求')
  const close = () => {
    tabs.splice(tabs.indexOf(t),1)
    const id=t.projectId
    if (tab===t) tab=tabs.findLast(other=>other.projectId===id)
    if (tab) render()
    else openTab(fresh(),false,null,id)
    persist()
  }
  if (t.dirty) dialog('放弃未保存的修改？',[],close,t.r.name,'放弃')
  else close()
}
function change() {
  tab.dirty=true
  renderTabs()
  cacheDraft()
}
function renderTabs() {
  $('tabs').replaceChildren()
  for (const t of tabs) {
    if (t.projectId!==project().id) continue
    const row=el('div','row tab'+(t===tab?' active':''))
    const b=button('',t.r.url,()=>{tab=t;render();cacheDraft()})
    b.append(el('small',t.r.method,t.r.method),el('span','',(t.r.name||'未命名')+(t.dirty?' *':'')))
    row.append(b,button('x','关闭',()=>closeTab(t)))
    $('tabs').append(row)
  }
  $('tabs').querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
const commonHeaders = [
  ['Content-Type','application/json'],['Accept','application/json'],
  ['Authorization','Bearer '],['Cookie',''],['User-Agent','YankAPI'],
  ['Cache-Control','no-cache'],['Accept-Language','zh-CN'],['X-API-Key','']
]
function tags(items,selected,select) {
  const bar=el('div','row tags')
  for (const label of items) {
    const b=button('',label,()=>{
      if (label!==selected) select(label)
    },label)
    b.setAttribute('aria-pressed',String(label===selected))
    bar.append(b)
  }
  return bar
}
function edit() {
  const r=tab.r, box=$('editor')
  const redraw=()=>{change();edit()}
  nav('editNav',['参数','请求头','请求体','鉴权','设置'],tab.edit,x=>{tab.edit=x;edit();cacheDraft()})
  box.replaceChildren()
  if (tab.edit==='参数') {
    const rows=queryRows(r.url)
    box.append(table(rows,()=>{
      $('url').value=r.url=withQuery(r.url,rows)
      change()
    }))
  }
  if (tab.edit==='请求头') {
    const bar=el('div','row presets')
    for (const [name,value] of commonHeaders) {
      const b=button('plus',value?name+' · '+value:name,()=>{
        if (name==='Authorization' && r.auth!=='无') return toast('请先在鉴权中选择“无”')
        const index=quickHeader(r.headers,name,value)
        redraw()
        const field=box.querySelectorAll('.pair')[index].querySelectorAll('input')[1]
        field.focus()
        field.select()
      },name)
      bar.append(b)
    }
    box.append(bar,table(r.headers,change,'请求头名称'))
  }
  if (tab.edit==='请求体') {
    const bar=tags(['无','JSON','文本','表单'],r.type,v=>{r.type=v;redraw()})
    box.append(bar)
    if (r.type==='表单') box.append(table(r.form,change,'字段名'))
    if (['JSON','文本'].includes(r.type)) {
      const area=el('textarea')
      area.value=r.body
      area.placeholder=r.type==='JSON'?'{}':'请求正文'
      area.spellcheck=false
      area.oninput=()=>{r.body=area.value;change()}
      box.append(area)
      if (r.type==='JSON') bar.append(button('braces','格式化 JSON',()=>{
        try { r.body=area.value=JSON.stringify(JSON.parse(area.value),null,2);change() }
        catch {toast('JSON 格式不正确')}
      },'格式化'))
    }
  }
  if (tab.edit==='鉴权') {
    box.append(tags(['无','Bearer','Basic'],r.auth,v=>{r.auth=v;redraw()}))
    if (r.auth==='Basic') box.append(input(r.user,'用户名',v=>{r.user=v;change()}))
    if (r.auth!=='无') box.append(input(r.secret,r.auth==='Basic'?'密码':'Token',v=>{r.secret=v;change()},'password'))
  }
  if (tab.edit==='设置') {
    const time=input(r.timeout,'超时',v=>{r.timeout=Number(v);change()},'number')
    Object.assign(time,{min:1,max:300})
    const follow=el('input')
    follow.type='checkbox'
    follow.checked=r.follow
    follow.onchange=()=>{r.follow=follow.checked;change()}
    const line=el('label','row'), line2=el('label','row')
    line.append('请求超时（秒）',time)
    line2.append(follow,'跟随同源重定向')
    box.append(line,line2)
  }
}
function response() {
  const {result:r,error,token,image}=tab
  const views=['响应体','原文','响应头']
  if (image) views.unshift('图片预览','Base64')
  const view=views.includes(tab.view)?tab.view:views[0]
  nav('responseNav',views,view,x=>{tab.view=x;response();cacheDraft()})
  $('send').innerHTML=icons[token?'square':'send']
  $('send').append(token?'取消':'发送')
  $('send').classList.toggle('stop',!!token)
  $('stats').textContent=''
  const imageView=view==='图片预览'||view==='Base64'
  $('copy').disabled=!r||!!(image && r.truncated && view!=='响应头')
  $('copy').title=imageView?'复制 Base64':'复制响应'
  const box=$('response')
  box.scrollTop=0
  if (!r) {
    const empty=el('div','empty')
    empty.innerHTML=icons[token?'loader-circle':error?'circle-alert':'inbox']
    empty.append(error|| (token?'请求中…':'等待发送请求'))
    return box.replaceChildren(empty)
  }
  $('stats').replaceChildren(el('b',r.status>=400?'bad':'ok',r.label),
    '  ·  '+r.ms+' ms  ·  '+r.size+' B'+(r.truncated?'（已截断）':'')+(image?'  '+image.mime:r.binary?'  Base64':''))
  if (imageView && r.truncated)
    return box.replaceChildren(el('div','empty','图片超过 10 MiB，响应已截断，无法预览或获取完整 Base64。'))
  if (view==='图片预览') {
    const img=el('img','response-image')
    img.alt='响应图片'
    img.onload=()=>{img.title=img.naturalWidth+' × '+img.naturalHeight}
    img.onerror=()=>img.replaceWith(el('div','empty','图片无法解码，可切换到 Base64 查看编码。'))
    box.replaceChildren(img)
    img.src='data:'+image.mime+';base64,'+image.base64
    return
  }
  let text=view==='Base64'?image.base64:r.body
  if (view==='响应头') text=Object.entries(r.headers).flatMap(([k,vs])=>vs.map(v=>k+': '+v)).join('\n')
  if (view==='响应体' && !r.binary && !r.truncated) {
    try {text=JSON.stringify(JSON.parse(text),null,2)} catch {}
  }
  box.replaceChildren(el('pre','',text))
}
function prepared() {
  const folder=folders().find(g=>g.id===tab.folderId)
  return prepare(tab.r,projectVariables(data.envs,project(),folder))
}
async function send() {
  const t=tab
  if (t.token) return invoke('http/cancel',{token:t.token}).catch(toast)
  let p
  try { p=prepared() } catch(e) {return toast(e)}
  if (!Number.isInteger(p.timeout)||p.timeout<1||p.timeout>300) return toast('超时应为 1 到 300 秒的整数')
  const snapshot=clone(t.r)
  const projectId=t.projectId
  t.token=uid()
  t.error=''
  t.result=null
  t.image=null
  response()
  try {
    t.result=await invoke('http/send',{...p,token:t.token},p.timeout*1000+5000)
    t.image=responseImage(t.result)
    if (t.image && t.view==='响应体') t.view='图片预览'
    if (!t.image && ['图片预览','Base64'].includes(t.view)) t.view='响应体'
  } catch(e) { t.error=e.message||String(e) }
  finally {
    t.token=null
    if (t===tab) response()
  }
  const {name,method,id}=snapshot
  const url=snapshot.url.split(/[?#]/)[0].replace(/\/\/[^/]*@/,'//')
  data.history.unshift({name,method,id,url,projectId,status:t.result?.status||'失败',time:new Date().toLocaleString()})
  let count=0
  data.history=data.history.filter(h=>h.projectId!==projectId || ++count<=100)
  persist()
  list()
}

function groupOf(id) {
  return id && data.groups.find(g=>g.items.some(x=>x.id===id))
}
function switchProject(id) {
  if (id===tab.projectId) return
  lastTab.set(tab.projectId,tab)
  const last=lastTab.get(id)
  const target=tabs.includes(last)&&last.projectId===id?last:tabs.findLast(t=>t.projectId===id)
  $('filter').value=''
  sidebar='集合'
  if (!target) return openTab(fresh(),false,null,id)
  tab=target
  render()
  cacheDraft()
}
function labeled(title,control) {
  const label=el('label','',title)
  label.append(control)
  return label
}
function projectDialog(current) {
  const name=input(current?.name||'','项目名称',()=>{})
  const env=options(el('select'),[['','不绑定'],...data.envs.map(e=>[e.id,e.name])],current?.envId||'',()=>{})
  const fields=[labeled('项目名称',name),labeled('项目环境',env)]
  if (current && data.projects.length>1) fields.push(button('trash-2','删除项目',()=>{
    const opened=tabs.filter(t=>t.projectId===current.id)
    if (folders().some(g=>g.items.length) || opened.some(t=>t.dirty||t.token)) return toast('请先移走项目中的请求并关闭草稿')
    if (data.history.some(h=>h.projectId===current.id)) return toast('请先清空此项目的历史记录')
    dialog('删除项目及空目录？',[],()=>{
      data.groups=data.groups.filter(g=>g.projectId!==current.id)
      for (const t of opened) tabs.splice(tabs.indexOf(t),1)
      const next=data.projects.find(p=>p!==current)
      data.projects=data.projects.filter(p=>p!==current)
      switchProject(next.id)
      lastTab.delete(current.id)
    },current.name,'删除')
  },'删除项目'))
  dialog(current?'项目设置':'新建项目',fields,()=>{
    const value=name.value.trim()
    if (!value || data.projects.some(p=>p!==current&&p.name===value)) throw Error('请输入不重复的项目名')
    if (current) {
      current.name=value
      current.envId=env.value
      render()
      persist()
    } else {
      const id=uid()
      data.projects.push({id,name:value,envId:env.value})
      data.groups.push({id:uid(),projectId:id,name:'默认目录',items:[]})
      switchProject(id)
    }
  })
  name.focus()
}
function removeItem(group,item) {
  if (!item && group.items.length) return toast('请先移走目录中的请求')
  if (!item && folders().some(g=>g.parentId===group.id)) return toast('请先移走子目录')
  if (!item && tabs.some(t=>t.folderId===group.id)) return toast('请先关闭或移走此目录下的标签')
  if (!item && folders().length===1) return toast('项目至少需要一个目录')
  dialog(item?'删除请求？':'删除目录？',[],()=>{
    if (item) {
      group.items=group.items.filter(x=>x!==item)
      const t=tabs.find(t=>t.r.id===item.id)
      if (t) {delete t.r.id;t.dirty=true}
    } else data.groups=data.groups.filter(g=>g!==group)
    persist()
    render()
  },(item||group).name,'删除')
}
function groupDialog(group,parentId=group?.parentId||'') {
  const name=input(group?.name||'','目录名称',()=>{})
  const dirs=folders()
  const roots=dirs.filter(g=>!g.parentId && g!==group)
  const parent=options(el('select'),[['','一级目录'],...roots.map(g=>[g.id,g.name])],parentId,()=>{})
  parent.disabled=!!group && dirs.some(g=>g.parentId===group.id)
  dialog(group?'编辑目录':parentId?'新建子目录':'新建目录',[name,labeled('上级目录',parent)],()=>{
    const value=name.value.trim()
    validateFolder(dirs,group,value,parent.value)
    const dest=group||{id:uid(),projectId:project().id,items:[]}
    dest.name=value
    dest.parentId=parent.value
    if (!group) data.groups.push(dest)
    folded.delete(parent.value)
    $('filter').value=''
    persist()
    list()
  })
}
function list() {
  const box=$('list'),history=sidebar==='历史'
  nav('sideNav',['集合','历史'],sidebar,v=>{sidebar=v;list()})
  $('add').title=history?'清空历史':'新建目录'
  $('add').innerHTML=icons[history?'trash-2':'folder-plus']
  $('add').onclick=()=>history ? dialog('清空当前项目的历史记录？',[],()=>{
    data.history=data.history.filter(h=>h.projectId!==project().id)
    persist()
    list()
  },project().name,'清空') : groupDialog()
  const term=$('filter').value.toLowerCase()
  const matches=r=>(r.name+' '+r.url).toLowerCase().includes(term)
  box.replaceChildren()
  function entry(r,g) {
    const row=el('div','row item'+(g?.parentId?' nested':g?' child':'')+(g&&r.id===tab.r.id?' active':''))
    const b=button('',r.url,()=>{
      const saved=g?r:folders().find(g=>g.items.some(x=>x.id===r.id))?.items.find(x=>x.id===r.id)
      openTab(saved||{...fresh(),name:r.name,url:r.url,method:r.method})
    })
    b.append(el('small',r.method,r.method),el('span','',g?r.name:r.status+' · '+r.url))
    if (!g) b.title=r.time+' '+r.url
    row.append(b)
    if (g) row.append(button('trash-2','删除请求',()=>removeItem(g,r)))
    box.append(row)
  }
  function folderRow(g,items,count) {
    const closed=folded.has(g.id)&&!term
    const row=el('div','row item'+(g.parentId?' child':''))
    const b=button(closed?'folder':'folder-open',g.name,()=>{
      if (closed) folded.delete(g.id)
      else folded.add(g.id)
      list()
    })
    b.append(el('span','',g.name+'  ('+count+')'))
    row.append(b,button('plus','在此目录新建请求',()=>openTab(fresh(),false,g)))
    if (!g.parentId) row.append(button('folder-plus','新建子目录',()=>groupDialog(null,g.id)))
    row.append(button('pencil','编辑目录',()=>groupDialog(g)),button('trash-2','删除目录',()=>removeItem(g)))
    box.append(row)
    if (!closed) items.forEach(x=>entry(x,g))
    return !closed
  }
  if (history) data.history.filter(h=>h.projectId===project().id && matches(h)).forEach(r=>entry(r))
  else for (const {root,children} of folderTree(folders())) {
    const full=root.name.toLowerCase().includes(term)
    const items=full?root.items:root.items.filter(matches)
    const visible=[]
    let count=items.length
    for (const child of children) {
      const all=full||child.name.toLowerCase().includes(term)
      const rows=all?child.items:child.items.filter(matches)
      if (all||rows.length) visible.push([child,rows])
      count+=rows.length
    }
    if (!full && !count && !visible.length) continue
    if (folderRow(root,items,count)) for (const [child,rows] of visible) folderRow(child,rows,rows.length)
  }
  if (!box.childElementCount) box.append(el('div','empty',term?'没有匹配项':'暂无记录'))
}
function save() {
  const r=tab.r,old=groupOf(r.id)
  const name=input(r.name,'请求名称',()=>{})
  const group=el('select')
  function showFolders(id) {
    const dirs=data.groups.filter(g=>g.projectId===id)
    const paths=folderTree(dirs).flatMap(({root,children})=>[
      [root.id,root.name],...children.map(g=>[g.id,root.name+' / '+g.name])
    ])
    options(group,paths,dirs.find(g=>g.id===tab.folderId)?.id||paths[0][0],()=>{})
  }
  const target=options(el('select'),data.projects.map(p=>[p.id,p.name]),tab.projectId,showFolders)
  showFolders(tab.projectId)
  dialog('保存请求',[name,labeled('所属项目',target),labeled('接口目录',group)],()=>{
    if (!name.value.trim()) throw Error('请输入请求名称')
    const dest=data.groups.find(g=>g.id===group.value&&g.projectId===target.value)
    if (tab.token && dest.projectId!==tab.projectId) throw Error('请先取消正在发送的请求')
    tab.projectId=dest.projectId
    tab.folderId=dest.id
    r.name=name.value.trim()
    r.id ||= uid()
    if (old) old.items=old.items.filter(i=>i.id!==r.id)
    dest.items.push(clone(r))
    folded.delete(dest.id)
    folded.delete(dest.parentId)
    sidebar='集合'
    $('filter').value=''
    tab.dirty=false
    persist()
    render()
  },'请求和凭证会明文保存。移动到其他项目后将使用目标项目的环境。','保存')
}
function editEnv(id) {
  const env=clone(data.envs.find(e=>e.id===id)||{name:'',rows:[]})
  const picker=options(el('select'),[['','新建环境'],...data.envs.map(e=>[e.id,e.name])],id,editEnv)
  const name=input(env.name,'环境名称',v=>env.name=v)
  const fields=[picker,name,table(env.rows,()=>{},'变量名')]
  if (id) fields.push(button('trash-2','删除环境',()=>dialog('删除环境？',[],()=>{
    data.envs=data.envs.filter(e=>e.id!==id)
    if (data.selected===id) data.selected=''
    for (const p of data.projects) if (p.envId===id) p.envId=''
    for (const g of data.groups) if (g.defaultsId===id) delete g.defaultsId
    persist()
    render()
  },env.name,'删除'),'删除环境'))
  dialog('管理环境',fields,()=>{
    env.name=env.name.trim()
    if (!env.name||data.envs.some(e=>e.name===env.name&&e.id!==id)) throw Error('请输入不重复的环境名')
    env.rows=pairs(env.rows).map(([k,v])=>[k.trim(),v])
    if (new Set(env.rows.map(([k])=>k)).size!==env.rows.length) throw Error('变量名重复')
    if (id) Object.assign(data.envs.find(e=>e.id===id),env)
    else {env.id=uid();data.envs.push(env)}
    project().envId=env.id
    persist()
    render()
  },'变量值以明文保存在 DBX 主机上。修改会影响所有绑定此环境的项目。','保存并启用')
}
function render() {
  options($('project'),data.projects.map(p=>[p.id,p.name]),project().id,switchProject)
  options($('env'),[['','无环境'],...data.envs.map(e=>[e.id,e.name])],project().envId,v=>{project().envId=v;persist()})
  $('env').title=project().name+' · 项目环境'
  $('name').value=tab.r.name
  $('url').value=tab.r.url
  options($('method'),methods,tab.r.method,v=>{tab.r.method=v;$('method').className=v;change()})
  $('method').className=tab.r.method
  renderTabs()
  list()
  edit()
  response()
}

document.querySelectorAll('[data-icon]').forEach(b=>b.insertAdjacentHTML('afterbegin',icons[b.dataset.icon]))
$('toggle').onclick=()=>document.body.classList.toggle(innerWidth<=760?'open':'closed')
$('dismiss').onclick=()=>$('overlay').hidden=true
$('new').onclick=()=>openTab()
$('newProject').onclick=()=>projectDialog()
$('editProject').onclick=()=>projectDialog(project())
$('manage').onclick=()=>editEnv(project().envId)
$('save').onclick=save
$('send').onclick=send
$('filter').oninput=list
$('name').oninput=()=>{tab.r.name=$('name').value;change()}
$('url').oninput=()=>{
  tab.r.url=$('url').value
  if (tab.edit==='参数') edit()
  change()
}
function previewImport(plan) {
  const groups=new Set(folders().filter(g=>!g.parentId).map(g=>g.name))
  const envs=new Set(data.envs.map(e=>e.name))
  function unique(name,names) {
    let result=name,i=2
    while (names.has(result)) result=name+' ('+(i++)+')'
    names.add(result)
    return result
  }
  const fields=[el('b','',plan.format+' · '+plan.count+' 个请求 · '+plan.variables.length+' 个变量')]
  const env=plan.variables.length?{id:uid(),name:unique(plan.name,envs),rows:plan.variables}:null
  const list=el('div','import-list')
  if (env) list.append(el('div','', '环境 · '+env.name))
  const first=plan.groups[0]?.items[0]
  if (first) plan.groups=importFolders(plan,project().id,unique(plan.rootName,groups),uid)
  for (const g of plan.groups) {
    if (env) g.defaultsId=env.id
    if (!g.items.length) continue
    const details=el('details')
    const path=g.parentId?plan.groups[0].name+' / '+g.name:g.name
    details.append(el('summary','',path+' ('+g.items.length+')'))
    for (const r of g.items) {
      r.id=uid()
      details.append(el('div','',r.method+'  '+r.name))
    }
    list.append(details)
  }
  fields.push(list)
  for (const msg of plan.warnings) fields.push(el('div','bad',msg))
  dialog('导入到 '+project().name,fields,()=>{
    if (!revision) throw Error('工作区不可用，无法导入')
    const work=async()=>{
      const next={...workspaceData(),groups:data.groups.concat(plan.groups),envs:env?data.envs.concat(env):data.envs}
      if (new TextEncoder().encode(JSON.stringify(next)).length>4*1024*1024) throw Error('导入后工作区超过 4 MiB，请拆分或清理后重试')
      revision=await invoke('workspace/save',{data:next,revision})
      data.groups.push(...plan.groups)
      if (env) data.envs.push(env)
      sidebar='集合'
      $('filter').value=''
      $('overlay').hidden=true
      if (first) openTab(first)
      else render()
      toast(plan.count?'已导入 '+plan.count+' 个请求':'已导入环境 '+env.name)
    }
    $('confirm').disabled=$('dismiss').disabled=true
    saving=saving.then(work).catch(toast).finally(()=>{
      $('confirm').disabled=$('dismiss').disabled=false
    })
    return false
  },'请求和变量将以明文保存在 DBX 主机上。','确认导入')
}
$('import').onclick=()=>{
  const area=el('textarea')
  area.placeholder='粘贴 OpenAPI 3 / Swagger 2 文档、Postman 集合或环境 JSON、cURL 命令'
  area.spellcheck=false
  const file=el('input')
  file.type='file'
  file.accept='.json,.yaml,.yml,.txt,.curl'
  file.onchange=async()=>{
    const selected=file.files[0]
    if (!selected) return
    area.value=''
    if (selected.size>8*1024*1024) return toast('文件超过 8 MiB，请拆分后导入')
    try {area.value=await selected.text()} catch {toast('文件读取失败')}
  }
  dialog('导入接口',[file,area],()=>{
    const text=area.value.trim()
    if (/^curl(\.exe)?\s/i.test(text)) return openTab(parseCurl(text),true)
    previewImport(parseDocument(text))
    return false
  },'','继续')
}
$('exportProject').onclick=()=>{
  try {previewExport(projectDocument(project(),folders()))}
  catch(e){toast(e)}
}
function previewExport(plan) {
  const formats=['JSON','YAML','Markdown','Word']
  let format=formats[0]
  const choice=el('div'),info=el('div','export-info'),list=el('div','import-list')
  const count=el('b','',plan.folders.length+' 个目录 · '+plan.count+' 个已保存接口')
  function select(value) {
    format=value
    choice.replaceChildren(tags(formats,format,select))
    info.textContent=format==='Word'?'Word 交付文档（.docx） · 含目录和字段表':
      format==='Markdown'?'Markdown 文档（.md） · 按目录列出全部接口':
        'OpenAPI 3.0.3 · 重复路由和无地址请求保存在扩展字段中'
  }
  select(format)
  for (const {names,items} of plan.folders) {
    const details=el('details')
    details.append(el('summary','',names.join(' / ')+' ('+items.length+')'))
    for (const r of items) {
      details.append(el('div','',[r.method,r.path,r.name].join('  ')))
      for (const note of r.notes) details.append(el('div','bad',note))
      if (r.notes.length) details.open=true
    }
    list.append(details)
  }
  dialog('导出文档 · '+plan.name,[choice,info,count,list],()=>{
    const confirm=$('confirm'),dismiss=$('dismiss')
    confirm.disabled=dismiss.disabled=choice.inert=true
    confirm.textContent='导出中…'
    exportDocument(plan,format).then(saved=>{
      if (saved) $('overlay').hidden=true
    }).catch(toast).finally(()=>{
      confirm.disabled=dismiss.disabled=choice.inert=false
      confirm.textContent='导出'
    })
    return false
  },'不含草稿、环境值、凭证和示例值。分享前请检查名称和路径中的敏感信息。','导出')
}
$('export').onclick=()=>{
  try {displayText('导出 cURL',toCurl(prepared()),'已展开环境变量，复制前请检查敏感信息。')}
  catch(e){toast(e)}
}
$('copy').onclick=async()=>{
  const text=tab.view==='图片预览'?tab.image.base64:$('response').textContent
  try {await navigator.clipboard.writeText(text);toast('已复制')}
  catch {displayText('复制响应',text)}
}
$('divider').onpointerdown=e=>e.currentTarget.setPointerCapture(e.pointerId)
$('divider').onpointermove=e=>{
  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
  const h=e.clientY-$('editor').getBoundingClientRect().top
  $('editor').style.setProperty('--editor',Math.max(72,h)+'px')
}
document.addEventListener('keydown',e=>{
  if (!$('overlay').hidden) {
    if (e.key==='Escape') $('dismiss').click()
    return
  }
  if ((e.ctrlKey||e.metaKey)&&e.key==='s') {e.preventDefault();save()}
  if (e.key==='Enter' && (e.target===$('url')||e.ctrlKey) && !tab.token) send()
})
async function start(){
  document.body.inert=true
  openTab()
  try {
    await window.dbxPlugin.ready
    const result=await invoke('workspace/load')
    const {session,...workspace}=result.data||{}
    if (!workspace.projects) data.projects=[]
    Object.assign(data,workspace)
    const restored=restoreSession(session,data.groups)
    if (restored.current) {
      tabs.splice(0,tabs.length,...restored.tabs)
      tab=restored.current
    }
    initProjects(data,tabs)
    revision=result.revision
    $('state').textContent=tabs.some(t=>t.dirty)?'草稿已恢复':'本地工作区'
    $('state').title='请求草稿和凭证会自动以明文保存在 DBX 主机上'
    render()
  } catch(e) { $('state').textContent='工作区不可用 · '+e.message }
  finally { document.body.inert=false }
}
start()

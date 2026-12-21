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
const tabs = []
const folded = new Set()
let tab,revision,sidebar='集合',saving=Promise.resolve()
const invoke = (method, params={},timeoutMs=15000) => window.dbxPlugin.invoke(method,params,{timeoutMs})
function persist() {
  $('state').textContent = '正在保存…'
  saving = saving.then(async()=>{
    if (!revision) throw Error('本地数据不可用，请重新打开插件')
    revision = await invoke('workspace/save',{data:clone(data),revision})
    $('state').textContent = '已保存至本地'
  }).catch(e=>{ $('state').textContent = '未保存 · '+e.message; toast(e) })
}
function openTab(r=fresh(),dirty=false) {
  let t = r.id && tabs.find(t=>t.r.id===r.id)
  if (!t) {
    t={r:openRequest(clone(r)),edit:'参数',view:'响应体',dirty}
    tabs.push(t)
  }
  tab=t
  document.body.classList.remove('open')
  render()
}
function closeTab(t) {
  if (t.token) return toast('请先取消正在发送的请求')
  const close = () => {
    tabs.splice(tabs.indexOf(t),1)
    if (tab===t) tab=tabs.at(-1)
    if (tab) render()
    else openTab()
  }
  if (t.dirty) dialog('放弃未保存的修改？',[],close,t.r.name,'放弃')
  else close()
}
function change() {
  tab.dirty=true
  renderTabs()
}
function renderTabs() {
  $('tabs').replaceChildren()
  for (const t of tabs) {
    const row=el('div','row tab'+(t===tab?' active':''))
    const b=button('',t.r.url,()=>{tab=t;render()})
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
  nav('editNav',['参数','请求头','请求体','鉴权','设置'],tab.edit,x=>{tab.edit=x;edit()})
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
  const {result:r,error,token,view}=tab
  nav('responseNav',['响应体','原文','响应头'],view,x=>{tab.view=x;response()})
  $('send').innerHTML=icons[token?'square':'send']
  $('send').append(token?'取消':'发送')
  $('send').classList.toggle('stop',!!token)
  $('stats').textContent=''
  $('copy').disabled=!r
  const box=$('response')
  if (!r) {
    const empty=el('div','empty')
    empty.innerHTML=icons[token?'loader-circle':error?'circle-alert':'inbox']
    empty.append(error|| (token?'请求中…':'等待发送请求'))
    return box.replaceChildren(empty)
  }
  $('stats').replaceChildren(el('b',r.status>=400?'bad':'ok',r.label),
    '  ·  '+r.ms+' ms  ·  '+r.size+' B'+(r.truncated?'（已截断）':'')+(r.binary?'  Base64':''))
  let text=r.body
  if (view==='响应头') text=Object.entries(r.headers).flatMap(([k,vs])=>vs.map(v=>k+': '+v)).join('\n')
  if (view==='响应体' && !r.binary && !r.truncated) {
    try {text=JSON.stringify(JSON.parse(text),null,2)} catch {}
  }
  box.replaceChildren(el('pre','',text))
}
function prepared() {
  const env=data.envs.find(e=>e.id===data.selected)
  const defaults=data.envs.find(e=>e.id===groupOf(tab.r.id)?.defaultsId)
  return prepare(tab.r,Object.fromEntries([...pairs(defaults?.rows||[]),...pairs(env?.rows||[])]))
}
async function send() {
  const t=tab
  if (t.token) return invoke('http/cancel',{token:t.token}).catch(toast)
  let p
  try { p=prepared() } catch(e) {return toast(e)}
  if (!Number.isInteger(p.timeout)||p.timeout<1||p.timeout>300) return toast('超时应为 1 到 300 秒的整数')
  const snapshot=clone(t.r)
  t.token=uid()
  t.error=''
  t.result=null
  response()
  try {
    t.result=await invoke('http/send',{...p,token:t.token},p.timeout*1000+5000)
  } catch(e) { t.error=e.message||String(e) }
  finally {
    t.token=null
    if (t===tab) response()
  }
  const {name,method,id}=snapshot
  const url=snapshot.url.split(/[?#]/)[0].replace(/\/\/[^/]*@/,'//')
  data.history.unshift({name,method,id,url,status:t.result?.status||'失败',time:new Date().toLocaleString()})
  data.history.length=Math.min(100,data.history.length)
  persist()
  list()
}

function groupOf(id) {
  return data.groups.find(g=>g.items.some(x=>x.id===id))
}
function removeItem(group,item) {
  if (!item && group.items.length) return toast('请先移走集合中的请求')
  if (!item && data.groups.length===1) return toast('至少需要一个集合')
  dialog(item?'删除请求？':'删除集合？',[],()=>{
    if (item) {
      group.items=group.items.filter(x=>x!==item)
      const t=tabs.find(t=>t.r.id===item.id)
      if (t) {delete t.r.id;t.dirty=true}
    } else data.groups=data.groups.filter(g=>g!==group)
    persist()
    render()
  },(item||group).name,'删除')
}
function groupDialog(group) {
  const name=input(group?.name||'','集合名称',()=>{})
  dialog(group?'重命名集合':'新建集合',[name],()=>{
    const value=name.value.trim()
    if (!value || data.groups.some(g=>g!==group&&g.name===value)) throw Error('请输入不重复的集合名')
    if (group) group.name=value
    else data.groups.push({name:value,id:uid(),items:[]})
    persist()
    list()
  })
}
function list() {
  const box=$('list'),history=sidebar==='历史'
  nav('sideNav',['集合','历史'],sidebar,v=>{sidebar=v;list()})
  $('add').title=history?'清空历史':'新建集合'
  $('add').innerHTML=icons[history?'trash-2':'folder-plus']
  $('add').onclick=()=>history ? dialog('清空历史记录？',[],()=>{data.history=[];persist();list()},'','清空') : groupDialog()
  const term=$('filter').value.toLowerCase()
  const matches=r=>(r.name+' '+r.url).toLowerCase().includes(term)
  box.replaceChildren()
  function entry(r,g) {
    const row=el('div','row item'+(g?' child':'')+(g&&r.id===tab.r.id?' active':''))
    const b=button('',r.url,()=>{
      const saved=groupOf(r.id)?.items.find(x=>x.id===r.id)
      openTab(saved||{...fresh(),name:r.name,url:r.url,method:r.method})
    })
    b.append(el('small',r.method,r.method),el('span','',g?r.name:r.status+' · '+r.url))
    if (!g) b.title=r.time+' '+r.url
    row.append(b)
    if (g) row.append(button('trash-2','删除请求',()=>removeItem(g,r)))
    box.append(row)
  }
  if (history) data.history.filter(matches).forEach(r=>entry(r))
  else for (const g of data.groups) {
    const items=g.name.toLowerCase().includes(term)?g.items:g.items.filter(matches)
    if (term && !items.length && !g.name.toLowerCase().includes(term)) continue
    const closed=folded.has(g.id)&&!term
    const row=el('div','row item')
    const b=button(closed?'folder':'folder-open',g.name,()=>{
      if (closed) folded.delete(g.id)
      else folded.add(g.id)
      list()
    })
    b.append(el('span','',g.name+'  ('+items.length+')'))
    row.append(b,button('pencil','重命名集合',()=>groupDialog(g)),button('trash-2','删除集合',()=>removeItem(g)))
    box.append(row)
    if (!closed) items.forEach(x=>entry(x,g))
  }
  if (!box.childElementCount) box.append(el('div','empty',term?'没有匹配项':'暂无记录'))
}
function save() {
  const r=tab.r,old=groupOf(r.id)
  const name=input(r.name,'请求名称',()=>{})
  const group=options(el('select'),data.groups.map(g=>[g.id,g.name]),old?.id||data.groups[0].id,()=>{})
  dialog('保存请求',[name,group],()=>{
    if (!name.value.trim()) throw Error('请输入请求名称')
    const dest=data.groups.find(g=>g.id===group.value)
    r.name=name.value.trim()
    r.id ||= uid()
    if (old) old.items=old.items.filter(i=>i.id!==r.id)
    dest.items.push(clone(r))
    folded.delete(dest.id)
    sidebar='集合'
    $('filter').value=''
    tab.dirty=false
    persist()
    render()
  },'请求内容及凭证将以明文保存在 DBX 主机上。','保存')
}
function editEnv(id) {
  const env=clone(data.envs.find(e=>e.id===id)||{name:'',rows:[]})
  const picker=options(el('select'),[['','新建环境'],...data.envs.map(e=>[e.id,e.name])],id,editEnv)
  const name=input(env.name,'环境名称',v=>env.name=v)
  const fields=[picker,name,table(env.rows,()=>{},'变量名')]
  if (id) fields.push(button('trash-2','删除环境',()=>dialog('删除环境？',[],()=>{
    data.envs=data.envs.filter(e=>e.id!==id)
    if (data.selected===id) data.selected=''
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
    data.selected=env.id
    persist()
    render()
  },'变量值将以明文保存在 DBX 主机上。','保存并启用')
}
function render() {
  options($('env'),[['','无环境'],...data.envs.map(e=>[e.id,e.name])],data.selected,v=>{data.selected=v;persist()})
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
$('manage').onclick=()=>editEnv(data.selected)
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
  const groups=new Set(data.groups.map(g=>g.name))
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
  for (const g of plan.groups) {
    g.name=unique(g.name,groups)
    g.id=uid()
    if (env) g.defaultsId=env.id
    const details=el('details')
    details.append(el('summary','',g.name+' ('+g.items.length+')'))
    for (const r of g.items) {
      r.id=uid()
      details.append(el('div','',r.method+'  '+r.name))
    }
    list.append(details)
  }
  fields.push(list)
  for (const msg of plan.warnings) fields.push(el('div','bad',msg))
  dialog('确认导入',fields,()=>{
    if (!revision) throw Error('工作区不可用，无法导入')
    const work=async()=>{
      const next={...data,groups:data.groups.concat(plan.groups),envs:env?data.envs.concat(env):data.envs}
      if (new TextEncoder().encode(JSON.stringify(next)).length>4*1024*1024) throw Error('导入后工作区超过 4 MiB，请拆分或清理后重试')
      revision=await invoke('workspace/save',{data:next,revision})
      data.groups.push(...plan.groups)
      if (env) data.envs.push(env)
      sidebar='集合'
      $('filter').value=''
      $('overlay').hidden=true
      if (plan.count) openTab(plan.groups[0].items[0])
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
$('export').onclick=()=>{
  try {displayText('导出 cURL',toCurl(prepared()),'已展开环境变量，复制前请检查敏感信息。')}
  catch(e){toast(e)}
}
$('copy').onclick=async()=>{
  const text=$('response').textContent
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
  openTab()
  try {
    await window.dbxPlugin.ready
    const result=await invoke('workspace/load')
    if (result.data) Object.assign(data,result.data)
    revision=result.revision
    $('state').textContent='本地工作区'
    render()
  } catch(e) { $('state').textContent='工作区不可用 · '+e.message }
}
start()

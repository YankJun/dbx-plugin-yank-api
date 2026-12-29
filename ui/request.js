'use strict'
const methods = ['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']
const pairs = rows => rows.filter(([k]) => k.trim())
const fresh = () => ({
  name:'新建请求', method:'GET', url:'', headers:[], params:[], form:[],
  type:'无', body:'', auth:'无', user:'', secret:'', timeout:30, follow:true
})

function responseImage(r) {
  if (!r?.body) return null
  const header=Object.entries(r.headers).find(([k])=>k.toLowerCase()==='content-type')
  let mime=header?.[1]?.[0]?.split(';')[0].trim().toLowerCase()||''
  if (!/^image\/[a-z0-9.+-]+$/.test(mime)) {
    // 部分下载接口只返回通用类型，按文件头识别常见图片。
    const head=r.binary?atob(r.body.slice(0,32)):r.body.slice(0,256)
    if (head.startsWith('\x89PNG\r\n\x1a\n')) mime='image/png'
    else if (head.startsWith('\xff\xd8\xff')) mime='image/jpeg'
    else if (/^GIF8[79]a/.test(head)) mime='image/gif'
    else if (/^RIFF.{4}WEBP/s.test(head)) mime='image/webp'
    else if (/^.{4}ftypavi[fs]/s.test(head)) mime='image/avif'
    else if (/^BM.{4}\0\0\0\0/s.test(head)) mime='image/bmp'
    else if (/^\0\0\x01\0/.test(head)) mime='image/x-icon'
    else if (/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(head)) mime='image/svg+xml'
    else return null
  }
  if (r.truncated) return {mime,base64:''}
  if (r.binary) return {mime,base64:r.body}
  // 后端将有效 UTF-8 作为原文返回，按原始字节分块转换，避免调用栈溢出。
  const bytes=new TextEncoder().encode(r.body)
  let raw=''
  for (let i=0;i<bytes.length;i+=8192) raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return {mime,base64:btoa(raw)}
}

function splitURL(url) {
  const [,base,query='',hash=''] = url.match(/^([^?#]*)(?:\?([^#]*))?(#.*)?$/s)
  return {base,query,hash}
}

function queryRows(url) {
  return [...new URLSearchParams(splitURL(url).query)]
}

// 只编码参数中的字面量，保留可编辑的环境变量占位符。
function encodeQuery(rows) {
  const encode = value => value.split(/(\{\{[^{}]+\}\})/g)
    .map((part,i)=>i%2 ? part : new URLSearchParams([['',part]]).toString().slice(1)).join('')
  return rows.filter(([k,v])=>k||v).map(row=>row.map(encode).join('=')).join('&')
}

function withQuery(url,rows) {
  const {base,hash}=splitURL(url)
  const query=encodeQuery(rows)
  return base+(query?'?'+query:'')+hash
}

// 旧集合中的 params 是独立追加项，仅在打开时并入地址，不改动原记录。
function openRequest(r) {
  const extra=encodeQuery(pairs(r.params))
  if (!extra) return {...r,params:[]}
  const {base,query,hash}=splitURL(r.url)
  return {...r,url:base+'?'+(query?query+'&':'')+extra+hash,params:[]}
}

// 仅缓存编辑内容。已保存且未改动的请求直接引用集合，避免重复占用空间。
function tabSession(tabs,current) {
  return {
    active:tabs.indexOf(current),
    tabs:tabs.map(({r,edit,view,dirty,projectId,folderId})=>({
      edit,view,dirty,projectId,folderId,...(r.id && !dirty ? {id:r.id} : {request:r})
    }))
  }
}

function restoreSession(session,groups) {
  const restored=[]
  let current
  if (Array.isArray(session?.tabs)) {
    const saved=new Map(groups.flatMap(g=>g.items.map(r=>[r.id,r])))
    session.tabs.forEach((item,i)=>{
      const r=item?.request||saved.get(item?.id)
      if (!r || typeof r.url!=='string') return
      const request=openRequest({...fresh(),...JSON.parse(JSON.stringify(r))})
      const t={r:request,edit:item.edit||'参数',view:item.view||'响应体',dirty:!!item.dirty,
        projectId:item.projectId,folderId:item.folderId}
      restored.push(t)
      if (i===session.active) current=t
    })
  }
  return {tabs:restored,current:current||restored[0]}
}

// 旧工作区沿用原有目录和请求 ID，恢复时以已保存的请求位置为准。
function initProjects(data,tabs) {
  if (!data.projects?.length) data.projects=[{id:'default',name:'默认项目',envId:data.selected||''}]
  const ids=new Set(data.projects.map(p=>p.id))
  const fallback=data.projects[0].id
  const locations=new Map()
  for (const group of data.groups) {
    if (!ids.has(group.projectId)) group.projectId=fallback
    for (const r of group.items) locations.set(r.id,group)
  }
  for (const item of data.history) {
    if (!ids.has(item.projectId)) item.projectId=locations.get(item.id)?.projectId||fallback
  }
  for (const t of tabs) {
    const folder=locations.get(t.r.id)
    if (folder) {
      t.projectId=folder.projectId
      t.folderId=folder.id
    }
    if (!ids.has(t.projectId)) t.projectId=fallback
  }
}

function folderTree(dirs) {
  const children=new Map()
  for (const g of dirs) {
    if (!children.has(g.parentId)) children.set(g.parentId,[])
    children.get(g.parentId).push(g)
  }
  return dirs.filter(g=>!g.parentId).map(root=>({root,children:children.get(root.id)||[]}))
}

function validateFolder(dirs,group,name,parentId) {
  if (!name || dirs.some(g=>g!==group && (g.parentId||'')===parentId && g.name===name))
    throw Error('同级目录名称不能为空或重复')
  if (!parentId) return
  const parent=dirs.find(g=>g.id===parentId)
  if (!parent || parent===group || parent.parentId || (group && dirs.some(g=>g.parentId===group.id)))
    throw Error('项目最多支持两层目录')
}

function projectVariables(envs,project,folder) {
  const defaults=envs.find(e=>e.id===folder?.defaultsId)
  const env=envs.find(e=>e.id===project.envId)
  return Object.fromEntries([...pairs(defaults?.rows||[]),...pairs(env?.rows||[])])
}

function quickHeader(rows,name,value) {
  const index=rows.findIndex(([k])=>k.trim().toLowerCase()===name.toLowerCase())
  if (index<0) return rows.push([name,value])-1
  if (!rows[index][1]) rows[index][1]=value
  return index
}

function prepare(r, vars) {
  const replace = (text,queryValue=false) => text.replace(/\{\{([^{}]+)\}\}/g, (_, k) => {
    if (!Object.hasOwn(vars, k.trim())) throw Error('缺少环境变量 ' + k)
    return queryValue ? encodeURIComponent(vars[k.trim()]) : vars[k.trim()]
  })
  const encode = rows => new URLSearchParams(pairs(rows).map(row => row.map(v=>replace(v)))).toString()
  const {base,query}=splitURL(openRequest(r).url.trim())
  const url = (replace(base)+(query?'?'+replace(query,true):'')).split('#')[0]
  if (!/^https?:\/\/./i.test(url)) throw Error('请输入完整的 HTTP(S) 地址')
  const headers = pairs(r.headers).map(([k,v]) => [replace(k.trim()),replace(v)])
  if (r.auth !== '无') {
    if (headers.some(([k]) => /^authorization$/i.test(k))) throw Error('请移除重复的 Authorization 请求头')
    const value = r.auth === 'Bearer' ? 'Bearer ' + replace(r.secret) :
      'Basic ' + btoa(unescape(encodeURIComponent(replace(r.user) + ':' + replace(r.secret))))
    headers.push(['Authorization',value])
  }
  const mime = {JSON:'application/json', '表单':'application/x-www-form-urlencoded','文本':'text/plain'}[r.type]
  if (mime && !headers.some(([k]) => /^content-type$/i.test(k))) headers.push(['Content-Type',mime])
  const body = r.type === '表单' ? encode(r.form) : mime ? replace(r.body) : ''
  return {url, method:r.method, headers, body, timeout:r.timeout, follow:r.follow}
}

// 仅解析常用参数，不调用系统终端，也不读取 @文件。
function parseCurl(input) {
  const args = []
  let word = '', quote = '', started = false
  for (let i=0; i<input.length; i++) {
    const c = input[i]
    if (!quote && /\s/.test(c)) {
      if (started) args.push(word)
      word = ''
      started = false
    } else if (c === '\\' && quote !== "'") {
      if (++i >= input.length) throw Error('cURL 转义不完整')
      if (input[i] === '\r' && input[i+1] === '\n') i++
      if (input[i] === '\n') continue
      if (quote && !/["\\\x60$]/.test(input[i])) word += '\\'
      word += input[i]
      started = true
    } else {
      started = true
      if (quote && quote === c) quote = ''
      else if (!quote && /['"]/.test(c)) quote = c
      else word += c
    }
  }
  if (quote) throw Error('cURL 引号不完整')
  if (started) args.push(word)
  if (!/^curl(\.exe)?$/i.test(args.shift())) throw Error('请粘贴 curl 命令')
  const r = fresh()
  r.name = '导入的请求'
  r.follow = false
  let explicit = false
  const next = () => {
    if (!args.length) throw Error('选项缺少参数')
    return args.shift()
  }
  while (args.length) {
    const a = next()
    if (['-X','--request'].includes(a)) { r.method = next().toUpperCase(); explicit = true }
    else if (['-H','--header'].includes(a)) {
      const header = next(), pos = header.indexOf(':')
      if (pos < 1) throw Error('请求头格式错误')
      r.headers.push([header.slice(0,pos),header.slice(pos+1).trim()])
    } else if (['-d','--data','--data-raw','--data-binary','--json'].includes(a)) {
      const value = next()
      if (value.startsWith('@') && a !== '--data-raw') throw Error('暂不支持从文件读取请求体')
      if (!explicit) r.method = 'POST'
      r.body += (r.body ? '&' : '') + value
      r.type = a === '--json' ? 'JSON' : '文本'
    } else if (['-u','--user'].includes(a)) {
      const [user,...pass] = next().split(':')
      Object.assign(r,{auth:'Basic',user,secret:pass.join(':')})
    } else if (['-L','--location'].includes(a)) r.follow = true
    else if (['-s','--silent','--compressed'].includes(a)) continue
    else if (a === '--url' || !a.startsWith('-')) {
      if (r.url) throw Error('一次只能导入一个地址')
      r.url = a === '--url' ? next() : a
    } else throw Error('暂不支持选项 ' + a)
  }
  if (!methods.includes(r.method) || !r.url) throw Error('请检查请求方法和地址')
  if (r.type === '文本') {
    const mime = r.headers.find(([k]) => /^content-type$/i.test(k))?.[1]
    if (mime?.includes('json')) r.type = 'JSON'
    if (!mime) r.headers.push(['Content-Type','application/x-www-form-urlencoded'])
  }
  return r
}

function toCurl(p) {
  const quote = s => "'" + s.replaceAll("'", "'\\''") + "'"
  const args = ['curl','-X',p.method,quote(p.url)]
  for (const [k,v] of p.headers) args.push('-H',quote(k + ': ' + v))
  if (p.body) args.push('--data-raw',quote(p.body))
  return args.join(' ')
}

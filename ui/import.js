'use strict'

// 全部解析在沙箱内完成，预览阶段不写入工作区。
function parseDocument(text) {
  text=text.trim()
  if (!text) throw Error('请选择文件或粘贴文档')
  if (new TextEncoder().encode(text).length>8*1024*1024) throw Error('文档过大，请拆分后导入')
  let doc
  try {
    doc=JSON.parse(text)
  } catch {
    try {
      doc=jsyaml.load(text,{schema:jsyaml.JSON_SCHEMA,maxDepth:80})
    } catch(e) {
      throw Error('文档解析失败'+(e.mark?'，请检查第 '+(e.mark.line+1)+' 行':''))
    }
  }
  // 拒绝循环和过度展开的 YAML 别名，避免在预览时耗尽内存。
  let left=300000,chars=16*1024*1024
  function check(value,depth) {
    if (--left<0 || depth>80 || (typeof value==='string' && (chars-=value.length)<0))
      throw Error('文档嵌套过深或展开后过大')
    if (value && typeof value==='object') for (const k of Object.keys(value)) {
      chars-=k.length
      check(value[k],depth+1)
    }
  }
  check(doc,0)
  const plan={format:'',groups:[],variables:[],warnings:new Set(),count:0}
  const byName=new Map()
  let size=0
  function add(name,r) {
    const key=String(name).trim()||'导入的接口'
    if (!methods.includes(r.method) || !r.url.trim() || /^(?!https?:)[a-z][\w+.-]*:/i.test(r.url)) {
      plan.warnings.add('已跳过地址为空或方法不支持的请求')
      return
    }
    size+=JSON.stringify(r).length
    if (size>4*1024*1024) throw Error('请求内容超过工作区上限，请拆分文档')
    if (!byName.has(key)) {
      const group={name:key,items:[]}
      byName.set(key,group)
      plan.groups.push(group)
    }
    byName.get(key).items.push(r)
    plan.count++
  }
  if (/^3\.\d+(\.\d+)?$/.test(doc?.openapi) || String(doc?.swagger)==='2.0' || doc?.swagger===2) {
    importSpec(doc,plan,add)
  } else if (doc?.info && Array.isArray(doc.item)) {
    importPostman(doc,plan,add)
  } else if (Array.isArray(doc?.values) && (doc.name || doc._postman_variable_scope==='environment')) {
    plan.format='Postman 环境'
    plan.name=String(doc.name||'导入的环境')
    plan.variables=postmanRows(doc.values)
    if (!plan.variables.length) throw Error('环境中没有启用的变量')
    return plan
  } else throw Error('请选择 OpenAPI 3、Swagger 2 或 Postman 集合、环境文档')
  if (!plan.count) throw Error('没有可导入的 HTTP 请求')
  return plan
}

function importFolders(plan,projectId,rootName,id) {
  const root={id:id(),projectId,name:rootName,items:[]}
  const result=[root]
  for (const group of plan.groups) {
    if (group.name===plan.rootName) root.items=group.items
    else result.push({id:id(),projectId,parentId:root.id,
      name:group.name.slice(plan.rootName.length+3),items:group.items})
  }
  return result
}

function importValue(v) {
  return v==null?'':typeof v==='object'?JSON.stringify(v):String(v)
}

function postmanRows(rows) {
  if (!Array.isArray(rows)) return []
  return rows.filter(x=>x?.key && !x.disabled && x.enabled!==false)
    .map(x=>[String(x.key),importValue(x.value)])
}

function importPostman(doc,plan,add) {
  const title=String(doc.info.name||'').trim()||'Postman'
  plan.rootName=title
  plan.format='Postman Collection'
  plan.name=title+' · 变量'
  plan.variables=postmanRows(doc.variable)
  function warn(message) {plan.warnings.add(message)}
  function auth(r,a) {
    if (!a || a.type==='noauth') return
    const fields=a[a.type]
    const values=Array.isArray(fields)?Object.fromEntries(postmanRows(fields)):fields||{}
    if (a.type==='apikey') {
      const pair=[String(values.key||'X-API-Key'),importValue(values.value)]
      if (values.in==='query') r.url=withQuery(r.url,[...queryRows(r.url),pair])
      else quickHeader(r.headers,...pair)
    } else if (r.headers.some(([k])=>/^authorization$/i.test(k))) return
    else if (a.type==='bearer') Object.assign(r,{auth:'Bearer',secret:importValue(values.token)})
    else if (a.type==='basic') Object.assign(r,{auth:'Basic',user:importValue(values.username),secret:importValue(values.password)})
    else warn('部分鉴权方式需手动配置')
  }
  function address(url) {
    if (typeof url==='string') url={raw:url}
    if (!url) return ''
    let raw=String(url.raw||'')
    if (!raw && url.host) {
      const host=Array.isArray(url.host)?url.host.join('.'):url.host
      const path=Array.isArray(url.path)?url.path.join('/'):url.path||''
      raw=(url.protocol?url.protocol+'://':'')+host+(url.port?':'+url.port:'')+(path?'/'+path:'')
    }
    if (url.query?.length) raw=withQuery(raw,postmanRows(url.query))
    const vars=new Map(postmanRows(url.variable))
    return raw.replace(/\/:([\w.-]+)(?=\/|[?#]|$)/g,(_,key)=>{
      const value=vars.get(key)
      if (!value) return '/{{'+key+'}}'
      return '/'+(value.includes('{{')?value:encodeURIComponent(value))
    })
  }
  function visit(folder,path,inherited) {
    if (folder.event?.length) warn('已忽略 Postman 脚本')
    for (const item of folder.item) {
      if (Array.isArray(item?.item)) {
        visit(item,path+' / '+(String(item.name||'').trim()||'未命名'),item.auth||inherited)
        continue
      }
      if (!item?.request) {warn('已跳过无请求的条目');continue}
      if (item.event?.length) warn('已忽略 Postman 脚本')
      const q=typeof item.request==='string'?{url:item.request}:item.request
      const r=fresh()
      r.method=String(q.method||'GET').toUpperCase()
      r.url=address(q.url)
      r.name=String(item.name||r.url)
      r.headers=typeof q.header==='string'?q.header.split(/\r?\n/).filter(h=>h.indexOf(':')>0)
        .map(h=>[h.slice(0,h.indexOf(':')).trim(),h.slice(h.indexOf(':')+1).trim()]):postmanRows(q.header)
      auth(r,q.auth||inherited)
      const body=q.body
      if (body && !body.disabled) {
        if (body.mode==='raw') {
          r.body=importValue(body.raw)
          r.type=body.options?.raw?.language==='json'||r.headers.some(([k,v])=>/^content-type$/i.test(k)&&/json/i.test(v))?'JSON':'文本'
        } else if (body.mode==='urlencoded') {
          r.type='表单'
          r.form=postmanRows(body.urlencoded)
        } else if (body.mode && body.mode!=='none') warn('已跳过不支持的请求体类型 '+body.mode)
      }
      add(path,r)
    }
  }
  visit(doc,title,doc.auth)
}

function importSpec(doc,plan,add) {
  const v3=!!doc.openapi
  plan.format=v3?'OpenAPI '+doc.openapi:'Swagger 2.0'
  const title=String(doc.info?.title||'').trim()||plan.format
  plan.rootName=title
  plan.name=title+' · 变量'
  const warn=msg=>plan.warnings.add(msg)
  let budget=150000
  function resolve(value) {
    let hops=0
    while (value?.$ref) {
      const ref=value.$ref
      if (typeof ref!=='string'||!ref.startsWith('#/')||++hops>24) {
        warn('已跳过外部或循环引用')
        return {}
      }
      value=doc
      for (const part of ref.slice(2).split('/')) {
        const key=decodeURIComponent(part).replaceAll('~1','/').replaceAll('~0','~')
        if (!value || !Object.hasOwn(value,key)) {warn('部分引用不存在');return {}}
        value=value[key]
      }
    }
    return value||{}
  }
  function sample(schema,depth=0) {
    if (--budget<0) throw Error('模型过于复杂，请拆分后导入')
    if (depth>10) {warn('已截断递归或过深的模型');return null}
    const s=resolve(schema)
    const example=s.example??s.examples?.[0]??s.default??s.const??s.enum?.[0]
    if (example!==undefined) return example
    const branch=s.oneOf?.[0]||s.anyOf?.[0]
    if (branch) return sample(branch,depth+1)
    if (s.type==='array'||s.items) return [sample(s.items,depth+1)]
    if (s.properties||s.type==='object'||s.allOf) {
      const obj=Object.create(null)
      for (const sub of s.allOf||[]) Object.assign(obj,sample(sub,depth+1))
      for (const [k,v] of Object.entries(s.properties||{})) {
        if (!resolve(v).readOnly) obj[k]=sample(v,depth+1)
      }
      return obj
    }
    return {integer:0,number:0,boolean:false}[s.type]??''
  }
  function example(p) {
    const s=resolve(p.schema)
    return p.example??resolve(Object.values(p.examples||{})[0]).value??p['x-example']??p.default??
      s.example??s.examples?.[0]??s.default??s.enum?.[0]??p.enum?.[0]
  }
  function server(op,path) {
    let url
    if (v3) {
      const s=op.servers?.[0]||path.servers?.[0]||doc.servers?.[0]
      url=String(s?.url||'').replace(/\{([^{}]+)\}/g,(_,k)=>s.variables?.[k]?.default??'{{'+k+'}}')
    } else {
      const scheme=op.schemes?.[0]||doc.schemes?.[0]||'https'
      url=(doc.host?scheme+'://'+doc.host:'')+(doc.basePath||'')
    }
    if (url.startsWith('//')) url='https:'+url
    if (!/^(https?:\/\/|\{\{)/i.test(url)) {
      if (!plan.variables.length) plan.variables.push(['baseUrl',''])
      warn('相对路径需要在环境中填写 baseUrl')
      url='{{baseUrl}}'+(url&&!url.startsWith('/')?'/':'')+url
    }
    return url.replace(/\/+$/,'')
  }
  function body(r,mime,value) {
    if (mime==='application/x-www-form-urlencoded') {
      r.type='表单'
      r.form=Object.entries(value||{}).map(([k,v])=>[k,importValue(v)])
    } else if (mime.startsWith('multipart/')||mime==='application/octet-stream') {
      warn('已跳过 multipart 或二进制请求体')
      return
    } else {
      r.type=/json/i.test(mime)?'JSON':'文本'
      r.body=r.type==='JSON'?JSON.stringify(value,null,2):importValue(value)
    }
    quickHeader(r.headers,'Content-Type',mime)
  }
  function security(r,op,query) {
    const schemes=v3?doc.components?.securitySchemes:doc.securityDefinitions
    const requirements=op.security??doc.security
    if (requirements?.length>1) warn('多种鉴权方案仅导入第一组')
    for (const key of Object.keys(requirements?.[0]||{})) {
      const a=resolve(schemes?.[key])
      const kind=String(a.scheme||a.type).toLowerCase()
      if (kind==='apikey' && a.name && ['header','query'].includes(a.in)) {
        const rows=a.in==='query'?query:r.headers
        if (!rows.some(([k])=>k===a.name)) rows.push([a.name,'{{'+key+'}}'])
      } else if (kind==='basic') Object.assign(r,{auth:'Basic',user:'{{username}}',secret:'{{password}}'})
      else if (kind==='bearer') Object.assign(r,{auth:'Bearer',secret:'{{token}}'})
      else warn('部分鉴权方式需手动配置')
    }
  }
  for (const [route,item] of Object.entries(doc.paths||{})) {
    if (!route.startsWith('/')) continue
    const path=resolve(item)
    for (const [method,op] of Object.entries(path)) {
      if (!methods.includes(method.toUpperCase())) {
        if (method==='trace') warn('已跳过 TRACE 请求')
        continue
      }
      if (!op || typeof op!=='object') continue
      const r=fresh(),query=[],params=new Map()
      r.name=String(op.summary||op.operationId||route)
      r.method=method.toUpperCase()
      for (const p of [...(path.parameters||[]),...(op.parameters||[])].map(resolve)) {
        if (p.name) params.set(p.in+' '+p.name,p)
      }
      const endpoint=route.replace(/\{([^{}]+)\}/g,(_,key)=>{
        const v=example(params.get('path '+key)||{})
        return v==null?'{{'+key+'}}':encodeURIComponent(importValue(v))
      })
      r.url=server(op,path)+endpoint
      for (const p of params.values()) {
        const value=example(p)
        const pair=[String(p.name),importValue(value)]
        if (p.in==='query') query.push(pair)
        if (p.in==='header') r.headers.push(pair)
        if (p.in==='cookie') {
          const cookie=r.headers.find(([k])=>/^cookie$/i.test(k))
          if (cookie) cookie[1]+='; '+p.name+'='+pair[1]
          else r.headers.push(['Cookie',p.name+'='+pair[1]])
        }
        if (p.in==='body') body(r,op.consumes?.[0]||doc.consumes?.[0]||'application/json',value??sample(p.schema))
        if (p.in==='formData') {
          if (p.type==='file') warn('已跳过文件字段')
          else {r.form.push(pair);r.type='表单'}
        }
      }
      const content=resolve(op.requestBody).content||{}
      const types=Object.keys(content)
      const mime=types.find(t=>/json/i.test(t))||types[0]
      if (mime) body(r,mime,example(content[mime])??sample(content[mime].schema))
      security(r,op,query)
      if (query.length) r.url=openRequest({...r,params:query}).url
      const tag=String(op.tags?.[0]||'').trim()
      add(tag?title+' / '+tag:title,r)
    }
  }
}

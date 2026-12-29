'use strict'

async function exportDocument(plan,format) {
  const types={
    JSON:['json','application/json'],YAML:['yaml','application/yaml'],Markdown:['md','text/markdown'],
    Word:['docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document']
  }
  const [ext,contentType]=types[format]
  const name=plan.name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,72)+'-接口文档.'+ext
  let output
  if (format==='Word') output=await wordDocument(plan)
  else if (format==='Markdown') output=markdownDocument(plan)
  else {
    const doc=openApiDocument(plan)
    output=format==='JSON'?JSON.stringify(doc,null,2):jsyaml.dump(doc,{noRefs:true,lineWidth:-1})
  }
  const bytes=typeof output==='string'?new TextEncoder().encode(output):new Uint8Array(output)
  const host=window.dbxPlugin
  if (host?.capabilities?.fileTransfer?.beginSave) {
    const api=host.fileTransfer
    const target=await api.beginSave({name,contentType,size:bytes.length})
    if (!target) return false
    const {handleId,chunkBytes}=target
    const size=chunkBytes>0?Math.min(262144,chunkBytes):262144
    try {
      for (let i=0;i<bytes.length;i+=size) {
        const chunk=bytes.subarray(i,i+size)
        const result=await api.write(handleId,i,chunk)
        if (result?.written!=null && result.written!==chunk.length) throw Error('文件写入不完整')
      }
      await api.finish(handleId)
    } catch(e) {
      await api.cancel(handleId).catch(()=>{})
      throw e
    }
  } else {
    const a=document.createElement('a')
    a.download=name
    a.href=URL.createObjectURL(new Blob([bytes],{type:contentType}))
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  return true
}

// 只建立字段结构，后续序列化和排版均不接触原始请求或环境。
function documentSchema(values,depth=0) {
  if (depth>40) throw Error('请求体嵌套超过 40 层，请简化后再导出')
  const types=new Map()
  for (const value of values) {
    const type=value===null?'null':Array.isArray(value)?'array':Number.isInteger(value)?'integer':typeof value
    if (!types.has(type)) types.set(type,[])
    types.get(type).push(value)
  }
  const nullable=types.delete('null')
  if (types.has('number')) types.delete('integer')
  const schemas=[]
  for (const [type,list] of types) {
    const schema={type}
    if (nullable) schema.nullable=true
    if (type==='array') schema.items=documentSchema(list.flat(),depth+1)
    if (type==='object') {
      const fields=new Map()
      for (const item of list) for (const [key,value] of Object.entries(item)) {
        if (!fields.has(key)) fields.set(key,[])
        fields.get(key).push(value)
      }
      schema.properties=Object.fromEntries([...fields].map(([k,v])=>[k,documentSchema(v,depth+1)]))
    }
    schemas.push(schema)
  }
  if (!schemas.length) return nullable?{nullable:true}:{}
  return schemas.length===1?schemas[0]:{anyOf:schemas}
}

function documentRequest(saved) {
  const r=openRequest({...fresh(),...saved})
  const base=splitURL(r.url.trim()).base
  const relative=base.replace(/^(?:https?:)?\/\/[^/]*|^\{\{[^{}]+\}\}(?=\/|$)/i,'')
  const params=new Map()
  function field(location,name,type='string') {
    const key=location+' '+(location==='header'?name.toLowerCase():name)
    const old=params.get(key)
    if (!old) params.set(key,{in:location,name,schema:{type},...(location==='path'?{required:true}:{})})
    else if (location!=='path' && old.schema.type!=='array') old.schema={type:'array',items:old.schema}
  }
  let id=0
  const route=relative.split('/').map(part=>{
    const numeric=/^\d+$/.test(part)
    if (numeric || /^[a-f\d-]{24,}$/i.test(part) || /^[\w-]+\.[\w-]+\.[\w-]{12,}$/.test(part)) {
      const name=++id===1?'id':'id'+id
      field('path',name,numeric?'integer':'string')
      return '{'+name+'}'
    }
    return part.replace(/^:([\w.-]+)$/,'{$1}').replace(/\{\{([^{}]+)\}\}/g,'{$1}')
      .replace(/\{([^{}]+)\}/g,(_,key)=>{
        const name=key.trim()||'param'
        field('path',name)
        return '{'+name+'}'
      })
  }).join('/')
  const path=base?(route.startsWith('/')?route:'/'+route):''
  const notes=[]
  if (!path) notes.push('地址未填写')
  let auth=['Basic','Bearer'].includes(r.auth)?r.auth:''
  for (const [key] of pairs(queryRows(r.url))) field('query',key)
  for (const [key,value] of pairs(r.headers)) {
    const name=key.trim()
    if (/^authorization$/i.test(name)) {
      if (!auth) auth=/^basic\s/i.test(value)?'Basic':/^bearer\s/i.test(value)?'Bearer':'Authorization'
    } else if (!/^(accept|content-type)$/i.test(name)) field('header',name)
  }
  let body
  if (r.type==='表单') {
    const props=Object.create(null)
    for (const [k] of pairs(r.form)) props[k]=Object.hasOwn(props,k)?{type:'array',items:{type:'string'}}:{type:'string'}
    body={mime:'application/x-www-form-urlencoded',schema:{type:'object',properties:props}}
  } else if (r.type==='JSON') {
    let schema={}
    try {
      const json=JSON.parse(r.body.replace(/"(?:[^"\\]|\\.)*"|\{\{[^{}]+\}\}/g,s=>s[0]==='"'?s:'""'))
      schema=documentSchema([json])
    } catch(e) {
      if (!(e instanceof SyntaxError)) throw e
      notes.push('JSON 无法解析，未列出请求体字段')
    }
    body={mime:'application/json',schema}
  } else if (r.type==='文本') body={mime:'text/plain',schema:{type:'string'}}
  const name=r.name===r.url||/^(https?:\/\/|\{\{)|[?].+=/i.test(r.name)?path||'未命名接口':r.name
  return {name,method:r.method,path,parameters:[...params.values()],auth,body,notes}
}

function projectDocument(project,groups) {
  const folders=[]
  let count=0
  function add(g,names) {
    const items=g.items.map(documentRequest)
    count+=items.length
    folders.push({names,items})
  }
  for (const {root,children} of folderTree(groups.filter(g=>g.projectId===project.id))) {
    add(root,[root.name])
    for (const child of children) add(child,[root.name,child.name])
  }
  return {name:project.name,folders,count}
}

const documentNote='字段类型根据已保存的请求推断。仅路径参数可确认必填，响应结构尚未定义。'
function openApiDocument(plan) {
  const doc={openapi:'3.0.3',info:{title:plan.name,version:'1.0.0',description:documentNote},tags:[],paths:{}}
  const routes=new Map(),tags=new Set()
  for (const {names,items} of plan.folders) {
    const label=names.join(' / ')
    let tag=label,i=1
    while (tags.has(tag)) tag=label+' ('+(++i)+')'
    tags.add(tag)
    doc.tags.push({name:tag,'x-yank-folder':names})
    for (const r of items) {
      const method=r.method.toLowerCase()
      const op={summary:r.name,tags:[tag],parameters:r.parameters,responses:{default:{description:'响应结构未定义'}}}
      if (r.notes.length) op.description=r.notes.join('。')
      if (r.body) op.requestBody={content:{[r.body.mime]:{schema:r.body.schema}}}
      if (r.auth) {
        doc.components||={securitySchemes:{}}
        doc.components.securitySchemes[r.auth]=r.auth==='Authorization'?
          {type:'apiKey',in:'header',name:'Authorization'}:{type:'http',scheme:r.auth.toLowerCase()}
        op.security=[{[r.auth]:[]}]
      }
      if (!r.path) {
        (doc['x-yank-unresolved']||=[]).push({method,...op})
        continue
      }
      // OpenAPI 同一模板路径每个方法只能出现一次，保留其余请求的独立结构。
      const shape=r.path.replace(/\{[^{}]+\}/g,'{}')
      if (!routes.has(shape)) routes.set(shape,r.path)
      const path=routes.get(shape),entry=doc.paths[path]||={}
      if (entry[method]) {
        (entry[method]['x-yank-variants']||=[]).push({path:r.path,...op})
        continue
      }
      if (path!==r.path) {
        const names=[...path.matchAll(/\{([^{}]+)\}/g)].map(m=>m[1])
        let i=0
        op.parameters=r.parameters.map(p=>p.in==='path'?{...p,name:names[i++]}:p)
      }
      entry[method]=op
    }
  }
  return doc
}

function documentRows(r) {
  const rows=[]
  function field(source,name,schema) {
    if (schema.anyOf) {
      for (const child of schema.anyOf) field(source,name,child)
      return
    }
    rows.push([source,name||'根节点',(schema.type||'未知')+(schema.nullable?' 或 null':'')])
    if (schema.items) field(source,name+'[]',schema.items)
    for (const [k,v] of Object.entries(schema.properties||{})) field(source,name?name+'.'+k:k,v)
  }
  for (const p of r.parameters) field(({path:'路径',header:'请求头',query:'查询'})[p.in],p.name,p.schema)
  if (r.body) field('请求体','',r.body.schema)
  return rows
}

function markdownDocument(plan) {
  const escape=s=>s.replace(/[\r\n]+/g,' ').replace(/([\\|*_~<>!#[\]`])/g,'\\$1')
  const lines=['# '+escape(plan.name)+' 接口文档','',plan.folders.length+' 个目录 · '+plan.count+' 个接口','',documentNote,'']
  for (const {names,items} of plan.folders) {
    lines.push((names.length===1?'## ':'### ')+escape(names.at(-1)),'')
    if (!items.length) lines.push('本级无接口。','')
    for (const r of items) {
      lines.push((names.length===1?'### ':'#### ')+escape(r.name),'','**'+r.method+'** '+escape(r.path),'',
        '鉴权方式为 '+(r.auth||'无')+'。'+(r.body?'请求体格式为 '+r.body.mime+'。':''),'')
      for (const note of r.notes) lines.push('> '+note,'')
      const rows=documentRows(r)
      if (rows.length) {
        lines.push('| 位置 | 字段 | 类型 |','| --- | --- | --- |')
        for (const row of rows) lines.push('| '+row.map(escape).join(' | ')+' |')
        lines.push('')
      }
    }
  }
  return lines.join('\n')
}

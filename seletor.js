const [open,cancel,empty,error,search] = ({
  en:['Open','Cancel','No matching files','Could not read Workspace','Search this folder'],
  es:['Abrir','Cancelar','Sin archivos','No se pudo leer Workspace','Buscar en esta carpeta']
})[(document.documentElement.lang || navigator.language).slice(0,2)] ||
  ['Abrir','Cancelar','Nenhum arquivo encontrado','Não foi possível ler o Workspace','Buscar nesta pasta']

function apiUrl(route) {
  const url = new URL('/api/apps/service-workspace.files/' + route, location.href);
  if (url.protocol === 'http:') {
    url.port = ({8001:'8000',8766:'8765'})[url.port] || url.port;
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  }
  return url;
}

const imageTypes={
  png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',
  svg:'image/svg+xml',avif:'image/avif',bmp:'image/bmp',tif:'image/tiff',tiff:'image/tiff'
};

export async function pickWorkspace({
  accept='', multiple=false, pathsOnly=false, root='', rootLabel='Workspace', start=root
}={}) {
  const host=document.createElement('div')
  const ui=host.attachShadow({mode:'closed'})
  ui.innerHTML=`<style>
    dialog{color:var(--paje-color-text,#fff);background:var(--paje-color-surface,#222);border:1px solid var(--paje-color-border,#555);border-radius:var(--paje-radius-lg,14px);font:14px system-ui;width:min(590px,86vw);padding:16px}
    dialog::backdrop{background:#0009}
    nav,footer{display:flex;gap:6px;overflow:auto}
    footer{justify-content:flex-end}
    input,button{color:inherit;background:var(--paje-color-surface-elevated,#333);border:0;border-radius:7px;font:inherit;padding:9px 12px;white-space:nowrap}
    button{cursor:pointer}
    button:enabled:hover,button[aria-pressed=true],button[data-open]{background:var(--paje-color-primary,#ed862a);color:#111}
    button:disabled{opacity:.5}
    main{height:min(45vh,335px);overflow:auto;margin:10px 0}
    main button{display:block;text-align:left;width:100%;background:transparent;overflow:hidden;text-overflow:ellipsis}
    input{width:100%;box-sizing:border-box;margin-top:10px}
    output{margin-right:auto;align-self:center}
  </style><dialog aria-label="Abrir arquivo do Workspace"><nav></nav><input type="search"><main></main><footer><output role="status"></output><button></button><button data-open disabled></button></footer></dialog>`
  const get=s=>ui.querySelector(s)
  const dialog=get('dialog'), nav=get('nav'), list=get('main'), filter=get('input')
  const confirm=get('[data-open]'), status=get('output'), close=get('footer button')
  const controller=new AbortController()
  let path='', rows=[], result=[], selected=new Set()
  const rules=accept.toLowerCase().split(',').map(s=>s.trim()).filter(Boolean)
  const allowed=row=>row.folder || !rules.length || rules.some(rule=>
    rule.startsWith('.') ? row.name.toLowerCase().endsWith(rule) :
    rule==='image/*' ? row.type.startsWith('image/') : row.type===rule)
  async function request(suffix='',params={}) {
    const url=apiUrl(suffix ? 'seletor'+suffix : 'pastas')
    url.search=new URLSearchParams({path,...params})
    const response=await fetch(url,{credentials:'include',cache:'no-store',signal:controller.signal})
    if(!response.ok){
      const body=await response.json().catch(()=>null)
      throw Error(typeof body?.detail==='string'?body.detail:`${error} (HTTP ${response.status}).`)
    }
    return response
  }
  function button(parent,text,action){
    const node=document.createElement('button')
    node.textContent=text
    node.onclick=action
    parent.append(node)
    return node
  }
  function render(){
    list.replaceChildren()
    for(const row of rows){
      if(!allowed(row)||!row.name.toLowerCase().includes(filter.value.toLowerCase()))continue
      const item=button(list,(row.folder?'▸  ':'    ')+row.name,()=>{
        if(row.folder)return browse([path,row.name].filter(Boolean).join('/'))
        if(!multiple)selected.clear()
        if(selected.has(row))selected.delete(row)
        else selected.add(row)
        for(const el of list.children)el.setAttribute('aria-pressed',selected.has(el.row))
        confirm.disabled=!selected.size
        status.textContent=selected.size||''
      })
      item.row=row
      if(!row.folder){
        item.setAttribute('aria-pressed',selected.has(row))
        item.ondblclick=()=>{selected.add(row);confirm.disabled=false;confirm.click()}
      }
    }
    if(!list.children.length)list.textContent=empty
  }
  let browsing=0
  async function browse(next){
    if(root&&next!==root&&!next.startsWith(root+'/'))return
    const ticket=++browsing
    path=next
    selected.clear()
    rows=[]
    confirm.disabled=true
    filter.value=''
    status.textContent='…'
    list.replaceChildren()
    nav.inert=true
    nav.replaceChildren()
    button(nav,rootLabel,()=>browse(root))
    const relative=root?path.slice(root.length).replace(/^\//,''):path
    const parts=relative?relative.split('/'):[]
    parts.forEach((name,i)=>button(nav,name==='Books'?'Livros':name==='Documents'?'Documentos':name,
      ()=>browse([root,...parts.slice(0,i+1)].filter(Boolean).join('/'))))
    nav.scrollLeft=nav.scrollWidth
    try{
      const entries=await (await request()).json()
      if(ticket!==browsing)return
      rows=entries.map(item=>({...item,folder:item.type==='dir',
        type:imageTypes[item.name.split('.').pop().toLowerCase()]||''}))
      status.textContent=''
      render()
    }catch(e){if(ticket===browsing)status.textContent=e.message}
    finally{if(ticket===browsing)nav.inert=false}
  }
  confirm.textContent=open
  confirm.onclick=async()=>{
    confirm.disabled=nav.inert=list.inert=filter.disabled=true
    const files=[]
    try{
      for(const {name,size,type} of selected){
        if(pathsOnly){files.push([path,name].filter(Boolean).join('/'));continue}
        const chunks=[]
        let offset=0
        do{
          status.textContent=Math.floor(offset*100/(size||1))+'%'
          const response=await request('/arquivo',{name,size,offset})
            const chunk=await response.arrayBuffer()
          if(!chunk.byteLength && offset<size)throw Error(error)
          chunks.push(chunk)
          offset+=chunk.byteLength
        }while(offset<size)
        files.push(new File(chunks,name,{type:type||'application/octet-stream'}))
      }
      result=files
      dialog.close()
    }catch{status.textContent=error}
    finally{confirm.disabled=nav.inert=list.inert=filter.disabled=false}
  }
  filter.placeholder=search
  filter.oninput=render
  close.textContent=cancel
  close.onclick=()=>dialog.close()
  document.body.append(host)
  dialog.showModal()
  browse(start)
  await new Promise(resolve=>dialog.onclose=resolve)
  controller.abort()
  host.remove()
  return result
}

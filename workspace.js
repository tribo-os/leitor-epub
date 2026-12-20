import {desktopOrigin} from '/paje-ui/js/core/TriboOrigin.js';

function workspaceUrl(route) {
  const url=new URL('/api/apps/service-workspace.files/' + route,
    location.protocol==='https:' ? location.origin : desktopOrigin());
  if(url.protocol==='http:'&&url.hostname==='localhost')url.hostname='127.0.0.1';
  return url;
}

async function request(route,path,body,signal){
  const url=workspaceUrl(route);
  url.searchParams.set('path',path);
  const options={cache:'no-store',credentials:'include',signal};
  if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const response=await fetch(url,options);
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw Error(typeof data?.detail==='string'?data.detail:'Workspace indisponível (HTTP '+response.status+').');
  return data;
}
export async function readBook(path, signal) {
  const parts = path.split('/');
  if (parts[0]!=='Books' || parts.length<3 || !/\.epub$/i.test(path) ||
      parts.some(part=>!part||/^[.@]|[\\\u0000-\u001f]/.test(part))) {
    throw new Error('No Saci, use Organizar para leitura para preparar este EPUB em Livros.');
  }
  const name=parts.pop();
  const folder=parts.join('/');
  try {
    const {content}=await request('conteudo',folder+'/livro.json',undefined,signal);
    if(JSON.parse(content).file!==name)throw new Error();
  } catch (error) {
    if(signal.aborted)throw error;
    throw new Error('Este EPUB precisa do pacote livro.json. Use Organizar para leitura no Saci.');
  }
  const { size, type } = await request('item', path, undefined, signal);
  if (type !== 'file' || !Number.isSafeInteger(size) || size <= 0 || size > 64 * 1024 * 1024) {
    throw new Error('Selecione um EPUB de até 64 MiB.');
  }
  const url = workspaceUrl('seletor/arquivo');
  url.search = new URLSearchParams({ path: folder, name, size });
  const data = new Uint8Array(size);
  for (let offset = 0; offset < size;) {
    url.searchParams.set('offset', offset);
    const response = await fetch(url, { credentials:'include', cache:'no-store', signal });
    if (!response.ok) throw new Error('Não foi possível ler o EPUB do Workspace.');
    const chunk = new Uint8Array(await response.arrayBuffer());
    if (!chunk.length || chunk.length > size - offset) throw new Error('O EPUB mudou durante a leitura.');
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}


import {desktopOrigin} from '/paje-ui/js/core/TriboOrigin.js';

function workspaceUrl(route) {
  return new URL('/api/apps/service-workspace.files/' + route,
    location.protocol==='https:' ? location.origin : desktopOrigin());
}

async function request(route,path,body,signal){
  const url=workspaceUrl(route);
  url.searchParams.set('path',path);
  const options={cache:'no-store',credentials:'include',signal};
  if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const response=await fetch(url,options);
  const data=await response.json();
  if(!response.ok)throw Error(data.detail||'HTTP '+response.status);
  return data;
}
export async function readBook(path, signal) {
  if (!/\.epub$/i.test(path) || path.split('/').some(part => !part || /^[.@]/.test(part) || part.includes('\\'))) {
    throw new Error('Selecione um EPUB do Workspace.');
  }
  const { size, type } = await request('item', path, undefined, signal);
  if (type !== 'file' || !Number.isSafeInteger(size) || size <= 0 || size > 64 * 1024 * 1024) {
    throw new Error('Selecione um EPUB de até 64 MiB.');
  }
  const parts = path.split('/');
  const name = parts.pop();
  const url = workspaceUrl('seletor/arquivo');
  url.search = new URLSearchParams({ path: parts.join('/'), name, size });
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


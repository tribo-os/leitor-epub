import {desktopOrigin} from '/paje-ui/js/core/TriboOrigin.js';

const origin=location.protocol==='https:'?location.origin:desktopOrigin();
const core=new URL('/api/leitor/',origin);
const workspace=new URL('/api/apps/service-workspace.files/leitor/',origin);
const service=location.protocol==='http'?fetch(new URL('preferencias',core),{
  cache:'no-store',credentials:'include'
}).then(response=>response.status===404?workspace:core,()=>workspace):Promise.resolve(core);

async function request(route,{params,body,method=body?'POST':'GET',signal}={}){
  const url=new URL(route,await service);
  if(params)url.search=new URLSearchParams(params);
  const response=await fetch(url,{method,signal,cache:'no-store',credentials:'include',
    headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
  if(!response.ok){
    if(response.status===401)throw Error('Entre novamente no Tribo OS para acessar seus marcadores.');
    if(response.status===403||response.status===404)throw Error('O serviço de leitura ainda não está disponível nesta instalação do Tribo OS.');
    const data=await response.json().catch(()=>null);
    throw Error(typeof data?.detail==='string'?data.detail:'O serviço de leitura retornou HTTP '+response.status+'.');
  }
  return response.json();
}

export const progress=(path,signal)=>request('progresso',{params:{path},signal});
export const saveProgress=body=>request('progresso',{body,signal:AbortSignal.timeout(6000)});
export const getMarks=(params,signal)=>request('marcadores',{params,signal});
export const getCategories=()=>request('categorias');
export const saveMark=body=>request('marcadores',{body});
export const deleteMark=id=>request('marcadores/'+encodeURIComponent(id),{method:'DELETE'});
// The existing API still requires a theme field. Keep its saved value for compatibility.
let storedTheme='dark';
export async function loadPreferences(){
  const {font,theme}=await request('preferencias');
  storedTheme=theme||storedTheme;
  return {font};
}
export const savePreferences=font=>request('preferencias',{body:{font,theme:storedTheme}});

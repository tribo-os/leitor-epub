import {desktopOrigin} from '/paje-ui/js/core/TriboOrigin.js';
import {pickWorkspace} from './seletor.js';
import {acceptFiles} from '/paje-ui/js/core/WorkspaceMedia.js';
import {readBook} from './workspace.js';
import {openPackage,renderSection} from './epub.js';
import {progress,saveProgress,getMarks,getCategories,saveMark,deleteMark,loadPreferences,savePreferences} from './database.js';

const $=id=>document.getElementById(id);
const content=$('content'), sidebar=$('sidebar'), dialog=$('annotation'), form=dialog.querySelector('form');
const search=$('query'), category=$('category-filter'), notice=$('notice');
const previous=$('previous'),next=$('next');
let book, transfer, pendingMark, bookmarkSearch, disposeSection, marksForSection;
let writeTimer, searchTimer, prefsTimer, sectionVersion=0, searchOffset=0, dbAvailable=true;
let preferences={font:20,theme:'sepia'};
let progressWrites=Promise.resolve();

function report(error){
  notice.textContent=error.message||String(error);
  notice.hidden=false;
}

function applyPreferences(){
  document.body.dataset.theme=preferences.theme;
  document.documentElement.style.setProperty('--reading-size',preferences.font+'px');
  $('theme').value=preferences.theme;
  $('smaller').disabled=preferences.font<=14;
  $('larger').disabled=preferences.font>=38;
}

function updatePreferences(update){
  preferences={...preferences,...update};
  applyPreferences();
  clearTimeout(prefsTimer);
  prefsTimer=setTimeout(()=>savePreferences(preferences).catch(report),200);
}

function fraction(){
  const height=content.scrollHeight-content.clientHeight;
  return height>0?Math.min(1,Math.max(0,content.scrollTop/height)):0;
}

function readingPosition(){
  if(!book)return null;
  return {path:book.path,section:book.index,fraction:fraction()};
}

function savePosition(position){
  clearTimeout(writeTimer);
  if(!position||!dbAvailable)return;
  progressWrites=progressWrites.then(()=>saveProgress(position)).catch(report);
}

function updatePosition(){
  if(!book)return;
  const percent=Math.min(100,Math.round(100*(book.index+fraction())/book.sections.length));
  const indicator=$('position');
  indicator.textContent=`${book.index+1} de ${book.sections.length} · ${percent}%`;
  document.querySelector('progress').value=percent;
}

function clearHighlights(){
  globalThis.CSS?.highlights?.delete('reader-markers');
}

function rangeFor(start,end){
  if(start===null||end===null||start===undefined||end===undefined)return null;
  const range=new Range(),walker=document.createTreeWalker(content,NodeFilter.SHOW_TEXT);
  let offset=0,started=false;
  for(let text=walker.nextNode();text;text=walker.nextNode()){
    const next=offset+text.length;
    if(!started&&start<next){range.setStart(text,start-offset);started=true}
    if(started&&end<=next){range.setEnd(text,end-offset);return range}
    offset=next;
  }
  return null;
}

function showPosition(mark){
  content.scrollTop=(content.scrollHeight-content.clientHeight)*(mark.fraction||0);
  const target=rangeFor(mark.start,mark.end);
  if(target&&target.toString().startsWith(mark.quote)){
    content.scrollTop+=target.getBoundingClientRect().top-content.getBoundingClientRect().top-70;
  }
  updatePosition();
}

async function refreshHighlights(){
  const current=book,version=sectionVersion;
  marksForSection?.abort();
  clearHighlights();
  if(!current||!dbAvailable||!globalThis.CSS?.highlights||!globalThis.Highlight)return;
  marksForSection=new AbortController();
  const {signal}=marksForSection;
  try{
    const {marks}=await getMarks({path:current.path,section:current.index,limit:250},signal);
    if(signal.aborted||version!==sectionVersion||current!==book)return;
    const ranges=marks.flatMap(mark=>{
      const range=rangeFor(mark.start,mark.end);
      return range&&range.toString().startsWith(mark.quote)?[range]:[];
    });
    CSS.highlights.set('reader-markers',new Highlight(...ranges));
  }catch(error){
    if(!signal.aborted)report(error);
  }
}

function display(index,position={fraction:0}){
  if(!book||index<0||index>=book.sections.length)return;
  clearTimeout(writeTimer);
  ++sectionVersion;
  book.index=index;
  clearHighlights();
  disposeSection?.();
  disposeSection=null;
  try{
    const {fragment,dispose}=renderSection(book.bytes,book,index);
    content.replaceChildren(fragment);
    disposeSection=dispose;
  }catch(error){
    content.textContent=error.message;
  }
  showPosition(position);
  previous.disabled=index===0;
  next.disabled=index===book.sections.length-1;
  for(const chapter of $('chapters').querySelectorAll('button[data-section]')){
    chapter.setAttribute('aria-current',String(Number(chapter.dataset.section)===index));
  }
  refreshHighlights();
}

function move(index){
  if(!book||index<0||index>=book.sections.length||index===book.index)return;
  display(index);
  savePosition(readingPosition());
}

async function open(path,marked=null){
  if(book?.path===path&&marked){
    display(marked.section,marked);
    savePosition(readingPosition());
    return;
  }
  savePosition(readingPosition());
  transfer?.abort();
  transfer=new AbortController();
  const {signal}=transfer;
  marksForSection?.abort();
  clearHighlights();
  disposeSection?.();
  disposeSection=null;
  book=null;
  previous.disabled=next.disabled=$('mark').disabled=$('toc').disabled=true;
  if(!$('chapters').hidden){$('chapters').hidden=true;sidebar.hidden=true;$('toc').setAttribute('aria-expanded','false')}
  notice.hidden=true;
  content.textContent='Carregando EPUB…';
  try{
    const bytes=await readBook(path,signal);
    if(signal.aborted)return;
    const parsed=openPackage(bytes);
    let saved=marked;
    if(!saved&&dbAvailable){
      try{saved=await progress(path,signal)}
      catch(error){if(!signal.aborted)report(error)}
    }
    if(signal.aborted)return;
    book={...parsed,bytes,path,title:parsed.title||path.split('/').pop(),index:0};
    $('title').textContent=book.title;
    $('mark').disabled=$('toc').disabled=false;
    const nav=$('chapters').querySelector('nav');
    nav.replaceChildren(...book.labels.map((label,index)=>{
      const button=document.createElement('button');
      button.type='button';
      button.dataset.section=index;
      button.textContent=label;
      button.onclick=()=>move(index);
      return button;
    }));
    display(Math.min(book.sections.length-1,saved?.section||0),saved||undefined);
    if(marked)savePosition(readingPosition());
  }catch(error){
    if(!signal.aborted){content.textContent='';report(error)}
  }
}

function textSelection(){
  const selection=window.getSelection();
  if(!selection?.rangeCount||selection.isCollapsed)return {};
  const range=selection.getRangeAt(0);
  if(!content.contains(range.startContainer)||!content.contains(range.endContainer))return {};
  const prefix=new Range();
  prefix.selectNodeContents(content);
  prefix.setEnd(range.startContainer,range.startOffset);
  const start=prefix.toString().length;
  const quote=range.toString().slice(0,1000);
  return {start,end:start+quote.length,quote};
}

async function updateCategories(){
  const categories=await getCategories();
  const chosen=category.value;
  category.replaceChildren(new Option('Todas as categorias',''),...categories.map(name=>new Option(name,name)));
  if(categories.includes(chosen))category.value=chosen;
  $('categories').replaceChildren(...categories.map(name=>new Option(name,name)));
}

function editMarker(mark=null){
  if(!book&&!mark)return;
  pendingMark=mark||{...readingPosition(),title:book.title,...textSelection()};
  form.elements.note.value=pendingMark.note||'';
  form.elements.category.value=pendingMark.category||'';
  form.elements.tags.value=(pendingMark.tags||[]).map(tag=>'#'+tag).join(' ');
  dialog.querySelector('blockquote').textContent=pendingMark.quote||'Posição atual no livro';
  $('remove-mark').hidden=!pendingMark.id;
  dialog.querySelector('[role="alert"]').hidden=true;
  dialog.showModal();
  updateCategories().catch(error=>dialogError(error));
}

function dialogError(error){
  const status=dialog.querySelector('[role="alert"]');
  status.textContent=error.message;
  status.hidden=false;
}

async function applyMarker(operation){
  const buttons=[...form.querySelectorAll('button')];
  buttons.forEach(button=>button.disabled=true);
  try{
    await operation();
    dialog.close();
    refreshHighlights();
    if(!$('annotations').hidden)reloadIndex();
  }catch(error){dialogError(error)}
  finally{buttons.forEach(button=>button.disabled=false)}
}

form.onsubmit=event=>{
  event.preventDefault();
  const {note,category,tags}=form.elements;
  applyMarker(()=>saveMark({...pendingMark,note:note.value,category:category.value,
    tags:tags.value.split(/[\s,]+/).filter(Boolean)}));
};
$('remove-mark').onclick=()=>applyMarker(()=>deleteMark(pendingMark.id));
$('cancel-mark').onclick=()=>dialog.close();
$('mark').onpointerdown=event=>event.preventDefault();
$('mark').onclick=()=>editMarker();

async function loadIndex(append=false){
  bookmarkSearch?.abort();
  bookmarkSearch=new AbortController();
  const {signal}=bookmarkSearch;
  const list=$('mark-list');
  if(!append){searchOffset=0;list.textContent='Buscando…'}
  try{
    const {marks,more}=await getMarks({q:search.value.trim(),category:category.value,offset:searchOffset},signal);
    if(signal.aborted)return;
    if(!append)list.replaceChildren();
    list.querySelector('[data-more]')?.remove();
    if(!marks.length&&!append)list.textContent='Nenhum marcador encontrado.';
    for(const mark of marks){
      const row=document.createElement('div');
      row.className='mark-row';
      const link=document.createElement('button');
      link.type='button';
      const title=document.createElement('strong');
      title.textContent=mark.quote||mark.note||mark.title;
      const details=document.createElement('small');
      details.textContent=[mark.title,mark.category,...mark.tags.map(tag=>'#'+tag)].filter(Boolean).join(' · ');
      link.append(title,details);
      link.onclick=()=>open(mark.path,mark);
      const edit=document.createElement('button');
      edit.type='button';edit.textContent='Editar';edit.onclick=()=>editMarker(mark);
      row.append(link,edit);list.append(row);
    }
    searchOffset+=marks.length;
    if(more){
      const button=document.createElement('button');
      button.type='button';button.textContent='Carregar mais';button.dataset.more='';
      button.onclick=()=>{button.disabled=true;loadIndex(true)};
      list.append(button);
    }
  }catch(error){
    if(!signal.aborted)list.textContent=error.message;
  }
}

async function reloadIndex(){
  await updateCategories().catch(report);
  if(!$('annotations').hidden)loadIndex();
}

function panel(name){
  const chapters=$('chapters'),annotations=$('annotations');
  const reopen=name==='toc'?chapters.hidden:annotations.hidden;
  chapters.hidden=name!=='toc'||!reopen;
  annotations.hidden=name!=='marks'||!reopen;
  sidebar.hidden=chapters.hidden&&annotations.hidden;
  $('marks').setAttribute('aria-expanded',String(!annotations.hidden));
  $('toc').setAttribute('aria-expanded',String(!chapters.hidden));
  if(!annotations.hidden){reloadIndex();search.focus()}
}

$('open').onclick=async()=>{
  try{
    const [path]=await pickWorkspace({accept:'.epub',pathsOnly:true,root:'Books',rootLabel:'Livros'});
    if(path)open(path);
  }catch(error){report(error)}
};
$('toc').onclick=()=>panel('toc');
$('marks').onclick=()=>panel('marks');
previous.onclick=()=>move(book.index-1);
next.onclick=()=>move(book.index+1);
$('theme').onchange=event=>updatePreferences({theme:event.target.value});
$('smaller').onclick=()=>updatePreferences({font:Math.max(14,preferences.font-2)});
$('larger').onclick=()=>updatePreferences({font:Math.min(38,preferences.font+2)});
search.oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>loadIndex(),180)};
category.onchange=()=>loadIndex();
content.addEventListener('scroll',()=>{
  if(!book)return;
  updatePosition();
  clearTimeout(writeTimer);
  writeTimer=setTimeout(()=>savePosition(readingPosition()),350);
},{passive:true});
content.addEventListener('keydown',event=>{
  if(!book||event.altKey||event.ctrlKey||event.metaKey)return;
  if(event.key==='ArrowRight'||event.key==='ArrowLeft'){
    event.preventDefault();
    move(book.index+(event.key==='ArrowRight'?1:-1));
  }
});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden')savePosition(readingPosition());
});
applyPreferences();
loadPreferences().then(settings=>{preferences=settings;applyPreferences()}).catch(error=>{
  dbAvailable=false;
  report(error);
});
acceptFiles(['application/epub+zip'],path=>open(path),report);

function epubDefault(answer=null){
  return new Promise((resolve,reject)=>{
    const {port1,port2}=new MessageChannel();
    const timeout=setTimeout(()=>{port1.close();reject(Error('O desktop não respondeu.'))},5000);
    port1.onmessage=({data})=>{
      clearTimeout(timeout);
      port1.close();
      if(data.error)reject(Error(data.error));else resolve(data);
    };
    parent.postMessage({type:'tribo:epub-default',answer},desktopOrigin(),[port2]);
  });
}

if(window!==parent){
  epubDefault().then(result=>{
    if(result.state!=='ask')return;
    const prompt=$('default-reader');
    const error=prompt.querySelector('[role="alert"]');
    prompt.querySelector('p').textContent=result.name+' abre arquivos EPUB atualmente.';
    prompt.addEventListener('cancel',event=>event.preventDefault());
    prompt.querySelector('form').onsubmit=async event=>{
      event.preventDefault();
      const buttons=[...event.currentTarget.querySelectorAll('button')];
      buttons.forEach(button=>{button.disabled=true});
      error.hidden=true;
      try{await epubDefault(event.submitter.value==='yes');prompt.close()}
      catch(e){error.textContent=e.message;error.hidden=false}
      finally{buttons.forEach(button=>{button.disabled=false})}
    };
    prompt.showModal();
  }).catch(error=>console.warn('Leitor EPUB · associação',error.message));
}

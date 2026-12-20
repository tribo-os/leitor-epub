import {unzipSync} from './vendor/fflate-0.8.2.js';

const markup = new Set(['article','section','div','p','span','h1','h2','h3','h4','h5','h6','strong','em','b','i',
  'blockquote','pre','code','ul','ol','li','br','hr','sup','sub','dl','dt','dd','figure','figcaption','table','thead','tbody','tr','th','td']);
const ignore = new Set(['head','script','style','iframe','object','svg','form','template','audio','video']);
const imageTypes = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif', webp:'image/webp' };
const decoder = new TextDecoder();

function archivePath(base, href) {
  const target = href?.split(/[?#]/,1)[0];
  if (!target) return null;
  const path = decodeURIComponent(target);
  if (/^\/|[:\\\\\x00-\x1f]/.test(path)) return null;
  const parts = base.split('/').slice(0,-1).filter(Boolean);
  for (const part of path.split('/')) {
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else if (part && part !== '.') {
      if (part === '__proto__') return null;
      parts.push(part);
    }
  }
  return parts.join('/');
}

function member(bytes, name, limit) {
  if (!name) return null;
  let entries = 0;
  const entriesByName = unzipSync(bytes, { filter(entry) {
    if (++entries > 12000) throw Error('O EPUB contém arquivos demais.');
    if (entry.name !== name) return false;
    if (entry.originalSize > limit || entry.size > limit) throw Error('Há uma seção muito grande neste EPUB.');
    return true;
  } });
  return Object.hasOwn(entriesByName, name) ? entriesByName[name] : null;
}

function xml(bytes, name) {
  const content = member(bytes, name, 2 * 1024 * 1024);
  if (!content) throw Error('Uma seção do EPUB está ausente.');
  const doc = new DOMParser().parseFromString(decoder.decode(content), 'application/xhtml+xml');
  if (doc.getElementsByTagName('parsererror').length) throw Error('O EPUB contém uma seção incompatível.');
  return doc;
}

export function openPackage(bytes) {
  if (bytes.length < 22 || bytes[0] !== 80 || bytes[1] !== 75 ||
      decoder.decode(member(bytes, 'mimetype', 64)) !== 'application/epub+zip') throw Error('Arquivo EPUB inválido.');
  const container = xml(bytes, 'META-INF/container.xml');
  const path = archivePath('', container.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path'));
  const doc = xml(bytes, path);
  const manifest = new Map([...doc.getElementsByTagNameNS('*','item')].map(item => [item.getAttribute('id'), item]));
  const sections = [...doc.getElementsByTagNameNS('*','itemref')].flatMap(ref => {
    const item = manifest.get(ref.getAttribute('idref'));
    if (!item || item.getAttribute('media-type') !== 'application/xhtml+xml') return [];
    const href = archivePath(path, item.getAttribute('href'));
    return href ? [href] : [];
  });
  if (!sections.length) throw Error('O EPUB não contém seções que possam ser exibidas.');
  const coverId = [...doc.getElementsByTagNameNS('*','meta')].find(meta => meta.getAttribute('name') === 'cover')?.getAttribute('content');
  const cover = [...manifest.values()].find(item => (item.getAttribute('properties') || '').split(/\s+/).includes('cover-image'))
    || manifest.get(coverId);
  const hrefLabels = new Map();
  const toc = [...manifest.values()].find(item => (item.getAttribute('properties') || '').split(/\s+/).includes('nav'));
  if (toc) {
    const tocPath = archivePath(path, toc.getAttribute('href'));
    try {
      const navDoc = xml(bytes,tocPath);
      const navs = [...navDoc.getElementsByTagNameNS('*','nav')];
      const nav = navs.find(node => node.getAttribute('epub:type')==='toc'||node.getAttribute('role')==='doc-toc') || navs[0];
      for (const link of nav?.getElementsByTagNameNS('*','a') || []) {
        const href = archivePath(tocPath,link.getAttribute('href'));
        if(href&&!hrefLabels.has(href))hrefLabels.set(href,link.textContent.trim().slice(0,160));
      }
    } catch { /* The spine still supplies the reading order. */ }
  } else {
    const ncx = [...manifest.values()].find(item => item.getAttribute('media-type')==='application/x-dtbncx+xml');
    if(ncx){
      const tocPath = archivePath(path,ncx.getAttribute('href'));
      try{
        for(const point of xml(bytes,tocPath).getElementsByTagNameNS('*','navPoint')){
          const href=archivePath(tocPath,point.getElementsByTagNameNS('*','content')[0]?.getAttribute('src'));
          const label=point.getElementsByTagNameNS('*','text')[0]?.textContent.trim();
          if(href&&label&&!hrefLabels.has(href))hrefLabels.set(href,label.slice(0,160));
        }
      }catch{ /* The spine still supplies the reading order. */ }
    }
  }
  return {
    labels:sections.map((href,i)=>hrefLabels.get(href)||'Seção '+(i+1)),
    title:doc.getElementsByTagNameNS('*','title')[0]?.textContent.trim().slice(0,500),
    sections,
    cover:archivePath(path, cover?.getAttribute('href'))
  };
}

export function renderSection(bytes, book, index) {
  const images = [];
  function dispose() {
    for (const src of images.splice(0)) URL.revokeObjectURL(src);
  }
  function image(path, label) {
    if (images.length >= 12) return null;
    const type = imageTypes[path?.split('.').pop().toLowerCase()];
    if (!type) return null;
    try {
      const data = member(bytes,path,4 * 1024 * 1024);
      if (!data) return null;
      const src = URL.createObjectURL(new Blob([data],{type}));
      images.push(src);
      const img = document.createElement('img');
      img.src = src;
      img.alt = label || '';
      return img;
    } catch { return null; }
  }
  function copy(node, parent, section, depth=0) {
    if (depth > 80) return;
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(node.textContent);
      return;
    }
    const tag = node.localName;
    if (!tag || ignore.has(tag)) return;
    if (tag === 'img') {
      const figure = image(archivePath(section,node.getAttribute('src')),node.getAttribute('alt'));
      if(figure)parent.append(figure);
      return;
    }
    const element = markup.has(tag) ? document.createElement(tag) : parent;
    if (element !== parent) parent.append(element);
    for (const child of node.childNodes) copy(child,element,section,depth+1);
  }
  try {
    const section = book.sections[index];
    const body = xml(bytes,section).getElementsByTagNameNS('*','body')[0];
    if (!body) throw Error('Seção sem conteúdo de leitura.');
    const fragment = document.createDocumentFragment();
    for (const node of body.childNodes) copy(node,fragment,section);
    if (!fragment.textContent.trim() && !fragment.querySelector('img') && index === 0) {
      const art = image(book.cover,'Capa do livro');
      if(art)fragment.append(art);
    }
    return {fragment,dispose};
  }catch(error){
    dispose();
    throw error;
  }
}

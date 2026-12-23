'use strict';

// Keep the Markdown editable in a native text input. Insert only at the
// captured range. Existing links and the selection itself are never rewritten.
function selection(input){
  const value=input.value,start=input.selectionStart,end=input.selectionEnd;
  if(!(start<end)||!value.slice(start,end).trim())throw Error('Select the text to link first.');
  const protectedText=/!?\[\[[^\n]*?\]\]|!?\[[^\]\n]*\](?:\((?:[^()\n]|\([^()\n]*\))*\)|\[[^\]\n]*\])|<https?:\/\/[^>]+>|https?:\/\/[^\s]+/gi;
  for(const m of value.matchAll(protectedText)){
    if(start<m.index+m[0].length&&end>m.index)throw Error('Select plain text outside the existing link.');
  }
  const text=value.slice(start,end);
  if(/[\[\]\\\r\n]/.test(text))throw Error('Select a plain label for the link.');
  return {value,start,end,text};
}
function replacement(text,url){
  const href=url.trim();
  let ok=false;
  if(/^https?:\/\/[^\s<>\\]+$/i.test(href)){
    try{ok=!!new URL(href).hostname;}catch{}
  }
  if(!ok)throw Error('Paste an http or https ticket or web address.');
  return '['+text+']('+href.replaceAll('(','%28').replaceAll(')','%29')+')';
}
function open(form,input,submit,el,button){
  if(form.querySelector('.lw-link-prompt'))return;
  const selected=selection(input);
  const panel=el(form,'div','lw-link-prompt');
  const field=el(panel,'input','lw-entry');
  field.type='url';field.placeholder='Paste ticket or web URL';
  field.setAttribute('aria-label','Link URL');
  input.readOnly=true;submit.disabled=true;
  const close=()=>{
    input.readOnly=false;submit.disabled=false;panel.remove();input.focus();
    input.setSelectionRange(selected.start,selected.end);
  };
  const error=el(panel,'small','lw-link-error');
  error.setAttribute('role','alert');
  const apply=()=>{
    if(input.value!==selected.value){error.textContent='The selection changed. Cancel and try again.';return;}
    let next;
    try{next=replacement(selected.text,field.value);}
    catch(e){error.textContent=e.message;field.focus();return;}
    close();
    // Electron's insertText retains the input's native Cmd-Z stack.
    const doc=input.ownerDocument;
    try{doc.execCommand?.('insertText',false,next);}catch{}
    if(input.value===selected.value)input.setRangeText(next,selected.start,selected.end,'end');
  };
  button(panel,'Insert link',apply,'mod-cta');
  button(panel,'Cancel link',close);
  panel.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'||(e.key==='Enter'&&e.target===field)){
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter')apply();else close();
    }
  });
  field.focus();
}
module.exports={selection,replacement,open};

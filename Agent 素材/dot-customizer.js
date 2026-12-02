(function(root){
  'use strict';
  const api=root.DotAgents;
  const colors=['#6983EC','#5560C7','#8C74D9','#B39DDB','#D880A4','#ED7494','#E66760','#F49A56','#EABD4D','#DBCB75','#A0B85B','#50B797','#399B93','#63BBD1','#5796D4','#87B9DA','#A3BEB1','#C8AC91','#A18275','#898AA0','#565E70','#343B48','#D8DCE3','#EEE8DC'];
  const dialog=document.createElement('dialog');
  dialog.className='dot-editor';
  dialog.setAttribute('aria-labelledby','dot-editor-title');
  dialog.innerHTML=`<form method="dialog"><header><h2 id="dot-editor-title">外观</h2><button value="cancel" aria-label="关闭外观设置">×</button></header><div class="dot-editor-preview" data-finish="volume"><span data-mood="working" id="dot-editor-avatar"></span></div><label>形状<select id="dot-editor-shape"></select></label><div class="dot-editor-colors" role="group" aria-label="预设颜色"></div><div class="dot-editor-color-inputs"><label>颜色<input type="color" id="dot-editor-color"></label><label>HEX<input id="dot-editor-hex" maxlength="7" pattern="#[0-9a-fA-F]{6}" aria-label="HEX 颜色"></label></div><label>眼距<input id="dot-editor-gap" type="range" min="9" max="18" step="1"></label><label>眼睛高度<input id="dot-editor-height" type="range" min="2.5" max="6" step=".5"></label><p class="dot-editor-note">保存在此浏览器，应用到这个角色。</p><p id="dot-editor-error" role="alert" hidden></p><footer><button type="button" id="dot-editor-reset">恢复原样</button><button value="cancel">取消</button><button type="button" id="dot-editor-save">保存外观</button></footer></form>`;
  document.body.append(dialog);
  const field=name=>dialog.querySelector('#dot-editor-'+name);
  let id=null,draft=null,opener=null;
  for(const [key,shape] of Object.entries(api.shapes)){
    const option=document.createElement('option');option.value=key;option.textContent=shape.name;field('shape').append(option);
  }
  function paint(){
    const host=field('avatar');host.dataset.pet=id;host.replaceChildren(api.create(id,draft));
    field('hex').value=draft.color;field('color').value=draft.color;
    dialog.querySelectorAll('.dot-editor-swatch').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.color===draft.color.toUpperCase())));
  }
  function fill(){field('shape').value=draft.shape;field('gap').value=draft.eyeGap;field('height').value=draft.eyeHeight;paint();}
  for(const color of colors){
    const button=document.createElement('button');button.type='button';button.className='dot-editor-swatch';button.style.background=color;button.dataset.color=color.toUpperCase();button.setAttribute('aria-label','颜色 '+color);button.addEventListener('click',()=>{draft.color=color;paint()});dialog.querySelector('.dot-editor-colors').append(button);
  }
  field('shape').addEventListener('change',()=>{draft.shape=field('shape').value;paint()});
  field('color').addEventListener('input',()=>{draft.color=field('color').value;paint()});
  field('hex').addEventListener('input',()=>{if(/^#[0-9a-f]{6}$/i.test(field('hex').value)){draft.color=field('hex').value;paint()}});
  for(const [name,key] of [['gap','eyeGap'],['height','eyeHeight']])field(name).addEventListener('input',()=>{draft[key]=Number(field(name).value);paint()});
  field('reset').addEventListener('click',()=>{draft=api.normalizeAppearance();draft.color=api.characters[id].color;fill()});
  field('save').addEventListener('click',()=>{
    if(!field('hex').reportValidity())return;
    try{
      api.saveAppearance(id,draft);
      document.querySelectorAll('svg[data-dot-avatar]').forEach(svg=>{if(svg.dataset.dotAvatar===id&&!dialog.contains(svg))svg.replaceWith(api.create(id));});
      if(root.RelayPanels)root.RelayPanels.close(dialog);else dialog.close();
    }catch{field('error').hidden=false;field('error').textContent='当前浏览器未能保存，请检查本地存储权限。';}
  });
  dialog.addEventListener('submit',event=>{
    if(!root.RelayPanels)return;
    event.preventDefault();
    root.RelayPanels.close(dialog);
  });
  dialog.querySelector('header button').dataset.panelDismiss='';
  dialog.addEventListener('close',()=>{if(!root.RelayPanels)opener?.focus();});
  root.DotCustomizer={open(characterId,trigger,identity={}){
    if(!api.characters[characterId])return;
    id=characterId;opener=trigger??document.activeElement;draft={...api.getAppearance(id)};draft.color??=api.characters[id].color;
    field('title').textContent=(identity.name || api.characters[id].name)+' · 外观';field('error').hidden=true;fill();
    if(root.RelayPanels)root.RelayPanels.open(dialog,{parent:opener?.closest('dialog[open]')});else dialog.showModal();
  }};
})(globalThis);

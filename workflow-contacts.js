(function (root) {
  'use strict';
  let sidebarSignature = '';
  let directory = null;

  function recentPeople() {
    const people = root.DJPeople.list();
    const names = new Map();
    for (const person of people) names.set(person.name,(names.get(person.name) || 0)+1);
    return people.map(person => {
      const last = root.DJPeople.messages(person.id).at(-1);
      const memberships = root.DJPeople.memberships(person.id);
      const projects = memberships.map(member => member.project.name);
      return {person, last, projects, ambiguous:names.get(person.name)>1, current:memberships.some(member => member.project === activeProject)};
    }).sort((a,b) => String(b.last?.at || '').localeCompare(String(a.last?.at || ''))
      || Number(b.current)-Number(a.current)
      || a.person.name.localeCompare(b.person.name,'zh-CN'));
  }

  function entry({person,last,projects,ambiguous}, parent, showPreview) {
    const row = element('li','');
    const link = button('people-link');
    link.dataset.personId = person.id;
    const avatar = element('span','people-avatar');
    avatar.setAttribute('aria-hidden','true');
    if (root.DotAgents.characters[person.avatarLane]) avatar.append(root.DotAgents.create(person.avatarLane,person.appearance));
    else avatar.textContent=person.name.slice(0,1);
    const text = element('span','people-label');
    text.append(element('span','people-name',person.name));
    const affiliation = projects.join(' · ') || person.functionLabel;
    const description = (showPreview && !ambiguous && last?.content) || affiliation;
    if (description) text.append(element('span','people-note',description));
    link.title = [person.name,affiliation].filter(Boolean).join(' · ');
    link.append(avatar,text);
    link.addEventListener('click',()=>root.DJPersonChat.open({personId:person.id,parent}));
    row.append(link);
    return row;
  }

  function paint() {
    const people = recentPeople();
    const recent = people.slice(0,4);
    const signature = JSON.stringify(recent.map(({person,last,projects,ambiguous})=>[person.id,person.name,person.appearance,projects,ambiguous,last?.content]));
    if (signature !== sidebarSignature) {
      sidebarSignature = signature;
      document.getElementById('recent-contacts').replaceChildren(...recent.map(item=>entry(item,null,true)));
    }
    if (directory?.open) directory.refresh(people);
    markCurrent();
  }

  function markCurrent() {
    const personId=root.RelayPanels.current?.dataset.personId;
    for(const link of document.querySelectorAll('#recent-contacts .people-link')) {
      if(personId && link.dataset.personId===personId)link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    }
  }

  function openDirectory() {
    if (directory?.open) return;
    const dialog=element('dialog','people-directory');
    dialog.setAttribute('aria-label','全部成员');
    const search=element('input','people-search');
    search.type='search'; search.placeholder='搜索成员或项目'; search.setAttribute('aria-label',search.placeholder);
    const list=element('ul','people-list');
    const empty=element('p','wf-profile-empty','没有找到成员');
    dialog.append(search,list,empty);
    dialog.refresh=people=>{
      const query=search.value.trim().toLocaleLowerCase();
      const found=people.filter(({person,projects})=>[person.name,person.functionLabel,...projects].join(' ').toLocaleLowerCase().includes(query));
      list.replaceChildren(...found.map(item=>entry(item,dialog,false)));
      empty.hidden=found.length>0;
    };
    search.addEventListener('input',()=>dialog.refresh(recentPeople()));
    dialog.addEventListener('relay-panel-resume',()=>dialog.refresh(recentPeople()));
    dialog.addEventListener('relay-panel-dismiss',()=>{dialog.remove();directory=null;},{once:true});
    directory=dialog;
    dialog.refresh(recentPeople());
    root.RelayPanels.open(dialog);
    search.focus({preventScroll:true});
  }

  function openProfile({personId,parent}) {
    const member=root.DJPeople.memberships(personId).find(entry=>entry.project===activeProject && entry.project.workflow);
    root.DJAgentProfile.open({personId,project:member?.project,lane:member?.lane,parent});
  }

  function init() {
    for (const link of document.querySelectorAll('[data-people-directory]')) link.addEventListener('click',openDirectory);
    document.addEventListener('relay-panel-change',markCurrent);
    root.DJPeople.subscribe(paint);
    paint();
  }
  root.DJPeopleUI={init,paint,openDirectory,openProfile};
})(globalThis);

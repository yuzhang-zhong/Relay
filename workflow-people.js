(function (root) {
  'use strict';

  function makeId(prefix) {
    return prefix + '-' + (root.crypto?.randomUUID?.() ?? (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)));
  }

  function memberFields(project, lane) {
    const member = project.workflow?.agents?.find(item => item.id === lane);
    const role = member?.role || (project.eda ? project.roles[lane] : project.agentFunctions?.[lane])
      || root.DotAgentIdentity?.genericRoles?.[lane] || '项目成员';
    const name = member?.name || project.eda?.agentNames?.[lane] || project.eda?.generatedNames?.[lane] || project.roles[lane];
    return {
      name, role, avatarLane:lane,
      functionLabel:member?.functionLabel || project.agentFunctions?.[lane] || root.DotAgentIdentity?.functionLabel?.(role) || role,
      appearance:member?.appearance && {...member.appearance},
      modelProvider:member?.modelProvider || project.workflow?.executionProvider || null, model:member?.model || ''
    };
  }

  function createStore(workspace, save = () => {}) {
    const listeners = new Set();
    const inherited = workspace.people;
    const people = workspace.people ??= [];
    const byId = new Map(people.map(person => [person.id, person]));
    function notify(event) {
      for (const listener of listeners) {
        try { listener(event); } catch (error) { console.error('更新会话视图失败', error); }
      }
    }
    function commit(undo, event) {
      try { save(); } catch (cause) {
        undo();
        throw new Error('无法保存到本机，请检查可用空间后重试。', {cause});
      }
      if (event) notify(event);
    }
    function required(id) {
      const person = byId.get(id);
      if (!person) throw new Error('找不到这位成员');
      return person;
    }
    function addPerson(project, lane, id) {
      const person = {id, ...memberFields(project, lane), originProjectId:project.id, messages:[], draft:''};
      byId.set(id, person);
      people.push(person);
      return person;
    }
    function makeMember(project, lane) {
      const map = project.personIds ??= {};
      const explicit = project.workflow?.agents?.find(item => item.id === lane)?.personId;
      const assigned = map[lane] || explicit;
      const person = byId.get(assigned) || addPerson(project, lane, assigned || makeId('person'));
      map[lane] = person.id;
      return person;
    }
    function importHistory(project, lane, person) {
      const history = project.workflow?.agentChats?.[lane];
      if (!Array.isArray(history) || !history.length) return false;
      const offsets = project.personChatOffsets ??= {};
      const start = offsets[lane] ?? 0;
      if (start === history.length) return false;
      for (let index = start <= history.length ? start : 0; index < history.length; index++) {
        const old = history[index];
        if (!old || typeof old.content !== 'string' || !old.content.trim()) continue;
        const id = old.personMessageId || old.messageId || old.id || 'legacy-' + JSON.stringify([project.id, lane, index]);
        const recipient = byId.get(old.personId) || person;
        if (recipient.messages.some(message => message.id === id)) continue;
        recipient.messages.push({id, role:old.role === 'assistant' ? 'assistant' : 'user',
          kind:'rework', content:old.content, at:old.at, projectId:project.id, taskId:old.taskId, lane});
      }
      offsets[lane] = history.length;
      return true;
    }
    function reconcile() {
      let changed = false;
      for (const project of workspace.projects) {
        for (const lane of Object.keys(project?.roles ?? {})) {
          let person = byId.get(project.personIds?.[lane]);
          if (!person) { person = makeMember(project, lane); changed = true; }
          if (importHistory(project, lane, person)) changed = true;
        }
      }
      if (changed) notify({type:'members'});
      return changed;
    }
    let dirty = !inherited;
    for (const person of people) {
      if (!Array.isArray(person.messages)) { person.messages = []; dirty = true; }
      for (const message of person.messages) {
        if (!['pending','sending'].includes(message.status)) continue;
        message.status = 'error';
        message.error = '上次回复中断，可以重试。';
        dirty = true;
      }
    }
    if (reconcile() || dirty) {
      // Existing projects can still be opened if the browser's storage is full.
      try { save(); } catch (error) { console.warn('稍后将重新保存成员会话', error); }
    }
    function forMember(project, lane) {
      if (!workspace.projects.includes(project) || !Object.hasOwn(project.roles ?? {}, lane)) return null;
      const known = byId.get(project.personIds?.[lane]);
      if (known) return known;
      reconcile();
      save();
      return byId.get(project.personIds[lane]);
    }
    function bind(project, lane, personId) {
      const person = required(personId);
      const previous = forMember(project, lane);
      if (!previous) throw new Error('找不到这个项目成员');
      if (previous === person) return person;
      // Keep all previously sent messages with their original recipient.
      importHistory(project, lane, previous);
      project.personIds[lane] = person.id;
      commit(() => {project.personIds[lane] = previous.id;}, {type:'members',personId});
      return person;
    }
    function memberships(id) {
      const result = [];
      for (const project of workspace.projects) {
        for (const lane of Object.keys(project?.roles ?? {})) {
          if (project.personIds?.[lane] === id) result.push({project, lane});
        }
      }
      return result;
    }
    function updatePerson(id, fields) {
      const person = required(id);
      const changes = {}, previous = {};
      for (const key of ['name','role','functionLabel','appearance','modelProvider','model']) {
        if (!Object.hasOwn(fields, key)) continue;
        let value = fields[key];
        if (['name','role','functionLabel'].includes(key)) {
          if (typeof value !== 'string' || !value.trim()) throw new Error('请填写成员资料');
          value = value.trim();
        }
        if (value === person[key]) continue;
        changes[key] = value;
        previous[key] = person[key];
      }
      if (!Object.keys(changes).length) return person;
      Object.assign(person, changes);
      commit(() => Object.assign(person, previous), {type:'profile',personId:id});
      return person;
    }
    function syncMember(project, lane, fields) {
      const person = forMember(project, lane);
      if (!person) return null;
      const profile = memberFields(project, lane);
      const keys = fields ? (Array.isArray(fields) ? fields : Object.keys(fields)) : Object.keys(profile);
      return updatePerson(person.id, Object.fromEntries(keys.map(key => [key, profile[key]])));
    }
    function append(personId, input) {
      const person = required(personId);
      if (!['user','assistant'].includes(input.role)) throw new Error('消息角色无效');
      if (typeof input.content !== 'string' || (!input.content.trim() && !(input.role === 'assistant' && input.status === 'pending'))) throw new Error('请输入消息内容');
      const id = input.id || makeId('message');
      const existing = person.messages.find(message => message.id === id);
      if (existing) {
        // A synchronous task update can persist the legacy project row before
        // its chat sender attaches the confirmed impact to the same message.
        if (existing.kind === 'rework' && input.kind === 'rework' && existing.content === input.content) {
          const extra = Object.entries(input).filter(([key,value]) => !Object.hasOwn(existing,key) && value !== undefined);
          if (extra.length) return updateMessage(personId,id,Object.fromEntries(extra));
        }
        return existing;
      }
      const message = {...input,id,at:input.at ?? new Date().toISOString(),kind:input.kind || 'chat'};
      person.messages.push(message);
      commit(() => person.messages.splice(person.messages.indexOf(message), 1), {type:'messages',personId,messageId:id});
      return message;
    }
    function updateMessage(personId, id, patch) {
      const person = required(personId);
      const index = person.messages.findIndex(message => message.id === id);
      if (index < 0) throw new Error('找不到这条消息');
      const old = person.messages[index], next = {...old,...patch,id,role:old.role,kind:old.kind};
      person.messages[index] = next;
      commit(() => { person.messages[index] = old; }, {type:'messages',personId,messageId:id});
      return next;
    }
    function setDraft(id, text) {
      const person = required(id);
      const previous = person.draft ?? '';
      if (previous === text) return;
      person.draft = text;
      commit(() => {person.draft = previous;});
    }
    const draft = id => required(id).draft ?? '';
    return {
      list:() => {reconcile();return people.slice();}, get:id => byId.get(id) ?? null,
      forMember, memberships, bind, reconcile, updatePerson, syncMember,
      messages:id => required(id).messages, append, updateMessage, draft, getDraft:draft, setDraft,
      subscribe(listener) {listeners.add(listener);return () => listeners.delete(listener);}
    };
  }
  root.DJPeople = {initialize(workspace, save) {Object.assign(this, createStore(workspace, save));}};
  if (typeof module !== 'undefined' && module.exports) module.exports = {createStore};
})(globalThis);

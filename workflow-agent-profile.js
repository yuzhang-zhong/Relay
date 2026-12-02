(function (root) {
  'use strict';

  function element(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }

  function button(className, text) {
    const item = element('button', className, text);
    item.type = 'button';
    return item;
  }

  function editProfile(project, lane, agent, parent, runtime, personId) {
    const editor = element('dialog', 'wf-agent-profile wf-profile-editor');
    editor.dataset.lane = agent.id;
    editor.setAttribute('aria-label', '编辑资料');
    const form = element('form', 'wf-profile-form');
    for (const [key, label, limit] of [['name', '姓名', 16], ['functionLabel', '职能标签', 5], ['role', '职责', 80]]) {
      const row = element('label', 'wf-profile-field');
      const field = element(key === 'role' ? 'textarea' : 'input');
      field.name = key;
      field.value = agent[key] ?? '';
      field.required = true;
      field.maxLength = limit;
      if (key === 'role') field.rows = 3;
      if (key === 'functionLabel') field.placeholder = '3–5 个汉字';
      row.append(element('span', '', label), field);
      form.append(row);
    }
    const error = element('p', 'wf-profile-error');
    error.setAttribute('role', 'alert');
    form.addEventListener('input', () => { error.textContent = ''; });
    const actions = element('div', 'wf-profile-form-actions');
    const cancel = button('wf-profile-button', '取消');
    cancel.dataset.profileCancel = '';
    cancel.addEventListener('click', () => root.RelayPanels.close(editor));
    const save = button('wf-profile-button wf-profile-save', '保存');
    save.type = 'submit';
    const availability = element('p', 'wf-profile-availability');
    availability.setAttribute('role', 'status');
    const syncAvailability = () => {
      const busy = project?.tasks.some(task => task.lane === lane && task.state === 'doing');
      save.disabled = busy;
      availability.textContent = busy ? '当前任务完成后可保存' : '';
    };
    syncAvailability();
    const unsubscribe = runtime?.subscribe(syncAvailability);
    form.addEventListener('submit', event => {
      event.preventDefault();
      try {
        const fields = Object.fromEntries(new FormData(form));
        if (project) root.DJWorkflow.updateAgentProfile(project, lane, fields);
        else {
          if (!/^\p{Script=Han}{3,5}$/u.test(fields.functionLabel) && fields.functionLabel !== agent.functionLabel)
            throw new Error('职能标签须为 3–5 个汉字');
          const person = root.DJPeople.updatePerson(personId, fields);
          const member = root.DJPeople.memberships(personId).find(item => item.project === activeProject && !item.project.workflow);
          if (member) {
            const {project:legacy,lane:slot}=member;
            if (legacy.eda) {
              const names=legacy.eda.agentNames || (legacy.eda.generatedNames ??= {});
              names[slot]=person.name;
            } else legacy.roles[slot]=person.name;
            (legacy.agentFunctions ??= {})[slot]=person.functionLabel;
            persistWorkspace();
            render();
          }
        }
        root.RelayPanels.close(editor);
      } catch (failure) {
        error.textContent = failure.message;
      }
    });
    actions.append(cancel, save);
    form.append(error, availability, actions);
    editor.append(form);
    editor.addEventListener('relay-panel-dismiss', () => {unsubscribe?.();editor.remove();}, {once:true});
    root.RelayPanels.open(editor, {parent});
    form.elements.namedItem('name').focus({preventScroll:true});
  }

  function open({project, lane, parent, modelControls, personId}) {
    const runtime = project ? root.DJWorkflow.getRuntime() : null;
    if (project && runtime?.project !== project) return;
    const readAgent = () => personId ? root.DJPeople.get(personId) : root.DJWorkflow.agentProfile(project,lane);
    let agent = readAgent();
    if (!agent) return;
    const avatarLane = agent.avatarLane || lane;
    const panel = element('dialog', 'wf-agent-profile');
    panel.setAttribute('aria-label', '成员资料');
    panel.dataset.lane = avatarLane;
    const hero = element('div', 'wf-profile-hero');
    const portrait = element('span', 'wf-profile-portrait');
    portrait.setAttribute('aria-hidden', 'true');
    const color = agent.appearance?.color || root.DotAgents?.characters[avatarLane]?.color;
    if (/^#[\da-f]{6}$/i.test(color)) portrait.style.setProperty('--profile-color', color);
    if (root.DotAgents?.characters[avatarLane]) portrait.append(root.DotAgents.create(avatarLane, agent.appearance));
    else portrait.textContent = agent.name.slice(0, 1);
    const name = element('h1', 'wf-profile-name');
    const label = element('p', 'wf-profile-function');
    const role = element('p', 'wf-profile-role');
    const edit = button('wf-profile-button', '编辑资料');
    edit.dataset.profileEdit = '';
    edit.addEventListener('click', () => editProfile(project, lane, agent, panel, runtime, personId));
    hero.append(portrait, name, label, role, edit);
    panel.append(hero);

    const section = element('section', 'wf-profile-work');
    section.append(element('h3', '', project ? '负责的任务' : '参与的项目'));
    const list = element('ul', 'wf-profile-tasks');
    const empty = element('p', 'wf-profile-empty', project ? '还没有分配任务' : '尚未加入项目');
    section.append(list, empty);
    panel.append(section);
    if (project?.workflow?.source === 'api') {
      const models = element('div', 'wf-profile-model');
      const assigned = root.DJWorkflow.agentProfile(project,lane);
      if (modelControls) modelControls(models, assigned, {lane});
      else root.DJExecution.modelControls?.(models, project, assigned);
      if (models.childElementCount) panel.append(models);
    }

    let previousTasks;
    function refresh() {
      agent = readAgent();
      if (!agent) return;
      name.textContent = agent.name;
      label.textContent = agent.functionLabel;
      role.textContent = agent.role;
      role.hidden = !agent.role || agent.role === agent.functionLabel;
      if (!project) {
        const memberships = root.DJPeople.memberships(personId);
        list.replaceChildren(...memberships.map(({project:memberProject}) => element('li','people-affiliation',memberProject.name)));
        empty.hidden = memberships.length > 0;
        return;
      }
      const tasks = project.tasks.filter(task => task.lane === lane);
      edit.disabled = tasks.some(task => task.state === 'doing');
      edit.textContent = edit.disabled ? '任务完成后可编辑' : '编辑资料';
      const signature = JSON.stringify(tasks.map(task => [task.id, task.title,
        root.DJWorkflow.taskLabel(task), root.DJWorkflow.taskGlyph(task)]));
      if (previousTasks === signature) return;
      previousTasks = signature;
      const focused = list.contains(document.activeElement) ? document.activeElement.dataset.profileTask : null;
      list.replaceChildren();
      for (const task of tasks) {
        const row = element('li');
        const entry = button('wf-profile-task', '');
        const status = root.DJWorkflow.taskLabel(task);
        entry.dataset.profileTask = task.id;
        entry.setAttribute('aria-label', task.title+'，'+status);
        const mark = element('span', 'wf-profile-status');
        mark.setAttribute('aria-hidden', 'true');
        mark.title = status;
        mark.append(icon(root.DJWorkflow.taskGlyph(task)));
        const caret = element('span', 'wf-profile-caret', '›');
        caret.setAttribute('aria-hidden', 'true');
        entry.append(mark, element('span', 'wf-profile-task-title', task.title), caret);
        entry.addEventListener('click', () => root.DJWorkflow.openTask(task.id, panel));
        row.append(entry);
        list.append(row);
        if (focused === task.id) entry.focus({preventScroll:true});
      }
      empty.hidden = tasks.length > 0;
    }
    refresh();
    const changed = () => { if (panel.open) refresh(); };
    const unsubscribe = runtime?.subscribe(changed);
    const unsubscribePerson = personId ? root.DJPeople.subscribe(changed) : null;
    panel.addEventListener('relay-panel-resume', refresh);
    panel.addEventListener('relay-panel-dismiss', () => { unsubscribe?.(); unsubscribePerson?.(); panel.remove(); }, {once:true});
    root.RelayPanels.open(panel, {parent});
  }

  root.DJAgentProfile = {open};
})(globalThis);

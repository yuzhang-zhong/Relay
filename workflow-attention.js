(function (root) {
  'use strict';

  function checkpointReady(project, stage) {
    if (!stage?.requiresApproval || stage.approved) return false;
    const tasks = project.tasks.filter(task => task.stage === stage.id);
    return tasks.length > 0 && tasks.every(task => task.state === 'done' && project.workflow.results?.[task.id]);
  }

  function runningStatus(tasks) {
    const active = tasks.filter(task => task.state === 'doing');
    const name = active[0]?.title;
    const progress = active.length > 1 ? name + '等 ' + active.length + ' 项正在执行'
      : name ? '正在处理「' + name + '」' : '正在安排任务';
    return { glyph: 'taskDoing', message: progress + ' · 无需操作' };
  }

  function qualityFinding(project, stageId) {
    const check = project.tasks.find(task => task.stage === stageId && task.kind === 'quality');
    const data = project.workflow.results?.[check?.id]?.data;
    if (!data) return '';
    const issues = [];
    if (Number.isInteger(data.duplicates) && data.duplicates > 0) issues.push(data.duplicates + ' 行完全重复');
    if (Number.isInteger(data.missingTotal) && data.missingTotal > 0) issues.push(data.missingTotal + ' 个空值');
    return issues.join('、');
  }

  function cleaningDecision(project, stageId) {
    const run = project.workflow;
    if (run.source !== 'local-demo') return null;
    const csv = run.inputs?.some(file => file.type === 'csv' || /\.csv$/i.test(file.name));
    if (!csv) return null;
    const quality = project.tasks.find(task => task.stage === stageId && (task.kind ?? task.id) === 'quality');
    const result = run.results?.[quality?.id];
    if (!quality || result?.source !== 'local-demo' || !Number.isInteger(result.data?.duplicates)) return null;
    const cleanTasks = project.tasks.filter(task => (task.kind ?? task.id) === 'clean');
    if (cleanTasks.length !== 1) return null;
    const clean = cleanTasks[0];
    const stageIndex = id => project.stages.findIndex(stage => stage.id === id);
    if (stageIndex(clean.stage) <= stageIndex(stageId) ||
        !DJRuntime.affectedTaskIds(project, quality.id).has(clean.id)) return null;
    return clean;
  }

  function describe(project, setup) {
    const run = project.workflow;
    if (!run) {
      if (setup || !project.eda) return null;
      if (project.eda.mode === 'waiting') {
        return { glyph: 'taskReview', message: '重复记录的处理规则待确认', action: '核对数据', type: 'eda-review' };
      }
      if (project.eda.mode === 'running') return runningStatus(project.tasks);
      return null;
    }
    if (run.mode === 'paused') return { glyph: 'taskPause', message: '已暂停' };
    if (run.mode === 'ready') return { glyph: 'taskTodo', message: '待开始' };

    const failed = project.tasks.find(task => task.state === 'error');
    if (failed) return { glyph: 'taskError', message: '「' + failed.title + '」执行失败', action: '查看问题', type: 'task', id: failed.id };
    const held = project.tasks.find(task => task.state === 'held');
    if (held) {
      const draft = run.results?.[held.id]?.status === 'draft';
      return { glyph: draft ? 'taskReview' : 'taskPause', message: '「' + held.title + (draft ? '」草稿待确认' : '」已挂起'),
        action: draft ? '审阅草稿' : '查看任务', type: 'task', id: held.id };
    }
    const gate = project.stages.find(stage => checkpointReady(project, stage));
    if (gate) {
      const issues = qualityFinding(project, gate.id);
      if (cleaningDecision(project, gate.id)) return {
        glyph: 'taskReview', message: issues || '重复记录的处理规则待确认',
        action: '核对规则', type: 'stage', id: gate.id
      };
      const message = '「' + gate.name + '」待确认' + (issues ? ' · ' + issues : '');
      return { glyph: 'taskReview', message, action: '核对产物', type: 'stage', id: gate.id };
    }

    const seen = new Set();
    const review = run.judge?.records?.find(record => {
      const result = run.results?.[record.taskId];
      if (!result || seen.has(record.taskId) || result.version !== record.version) return false;
      seen.add(record.taskId);
      return !record.reworkRequested && ['needs-rework', 'blocked'].includes(record.verdict);
    });
    if (review) {
      const title = project.tasks.find(task => task.id === review.taskId)?.title;
      if (title) return { glyph: 'taskReview', message: '「' + title + (review.verdict === 'blocked' ? '」复核未完成' : '」有返工建议'),
        action: '查看复核', type: 'judge', id: review.id };
    }
    if (run.mode === 'done') return { glyph: 'taskDone', message: '已完成' };
    if (run.mode === 'running') return runningStatus(project.tasks);
    return { glyph: 'taskWait', message: '等待处理' };
  }

  let reviewDialog;
  let reviewing;

  function stageVersions(project, stageId) {
    const versions = project.tasks.filter(task => task.stage === stageId)
      .map(task => [task.id, project.workflow.results?.[task.id]?.version]);
    const clean = cleaningDecision(project, stageId);
    return JSON.stringify([versions, project.workflow.source, clean?.id,
      clean && [project.workflow.settings?.duplicates ?? 'remove', project.workflow.results?.[clean.id]?.version, clean.state === 'doing']]);
  }

  function closeChangedReview(project) {
    if (!reviewDialog?.open) return;
    const stage = project.stages.find(item => item.id === reviewing.id);
    if (project !== reviewing.project || !checkpointReady(project, stage) ||
        stageVersions(project, stage.id) !== reviewing.versions) {
      root.RelayPanels.close(reviewDialog);
    }
  }

  function openStage(project, stageId) {
    const stage = project.stages.find(item => item.id === stageId);
    if (!checkpointReady(project, stage)) return;
    const clean = cleaningDecision(project, stageId);
    const runtime = DJWorkflow.getRuntime();
    if (!reviewDialog) {
      reviewDialog = document.createElement('dialog');
      reviewDialog.className = 'dialog attention-review';
      reviewDialog.setAttribute('aria-labelledby', 'attention-review-title');
      document.body.append(reviewDialog);
    }
    const make = (tag, text) => {
      const el = document.createElement(tag);
      el.textContent = text;
      return el;
    };
    const heading = make('h2', clean ? '确认重复记录的处理规则' : '核对「' + stage.name + '」的产物');
    heading.id = 'attention-review-title';
    reviewDialog.replaceChildren(heading);
    for (const task of project.tasks.filter(item => item.stage === stageId)) {
      const result = project.workflow.results[task.id];
      const item = document.createElement('details');
      const summary = document.createElement('summary');
      summary.append(make('strong', task.title), make('small', 'v' + result.version),
        make('span', result.summary));
      item.append(summary);
      item.addEventListener('toggle', () => {
        if (item.open && !item.querySelector('pre')) item.append(make('pre', result.content));
      });
      if (task.kind === 'quality' && qualityFinding(project, stage.id)) item.open = true;
      reviewDialog.append(item);
    }
    const originalRule = project.workflow.settings?.duplicates ?? 'remove';
    let selectedRule = originalRule;
    let rework = false;
    if (clean && typeof runtime?.setCleaningRule === 'function') {
      rework = clean.state === 'doing' || Boolean(project.workflow.results?.[clean.id]);
      const label = make('label', '完全重复的行');
      const select = document.createElement('select');
      for (const [value, text] of [['remove', '保留首条，移除其余重复行'], ['keep', '保留全部记录']]) {
        const option = make('option', text);
        option.value = value;
        select.append(option);
      }
      select.value = originalRule;
      const effect = make('p', '');
      effect.className = 'attention-rule-effect';
      const describeEffect = () => {
        selectedRule = select.value;
        const changed = selectedRule !== originalRule;
        const affected = DJRuntime.affectedTaskIds(project, clean.id);
        effect.textContent = changed && rework
          ? '修改规则后重新执行：' + project.tasks.filter(task => affected.has(task.id)).map(task => task.title).join('、') + '。旧版本保留。'
          : '只有每一列都相同的行才按此规则处理；空值和同编号的不同记录原样保留。';
      };
      select.addEventListener('change', describeEffect);
      describeEffect();
      label.append(select);
      reviewDialog.append(label, effect);
    }
    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const back = make('button', '返回');
    back.className = 'secondary';
    back.dataset.panelDismiss = '';
    back.onclick = () => root.RelayPanels.close(reviewDialog);
    const approve = make('button', clean ? '确认规则' : '确认检查点');
    approve.className = 'primary';
    approve.onclick = () => {
      closeChangedReview(activeProject);
      if (!reviewDialog.open) return;
      const wasPaused = project.workflow.mode === 'paused';
      if (selectedRule !== originalRule) runtime.setCleaningRule(selectedRule, { rework });
      root.RelayPanels.close(reviewDialog);
      DJWorkflow.approve(stage.id);
      if (!wasPaused && rework && selectedRule !== originalRule && project.workflow.mode === 'paused') runtime.start();
    };
    actions.append(back, approve);
    reviewDialog.append(actions);
    reviewing = { project, id: stage.id, versions: stageVersions(project, stage.id) };
    root.RelayPanels.open(reviewDialog);
  }

  function paint(project, setup) {
    closeChangedReview(project);
    const host = document.getElementById('workflow-attention');
    const message = document.getElementById('attention-message');
    const button = document.getElementById('attention-action');
    const status = describe(project, setup);
    host.hidden = !status;
    if (!status) return;
    const symbol = document.getElementById('attention-symbol');
    if (symbol.dataset.glyph !== status.glyph) {
      symbol.replaceChildren(icon(status.glyph));
      symbol.dataset.glyph = status.glyph;
    }
    const done = project.tasks.filter(task => task.state === 'done').length;
    const progress = done + '/' + project.tasks.length;
    const progressEl = document.getElementById('attention-progress');
    if (progressEl.textContent !== progress) progressEl.textContent = progress;
    const caption = document.getElementById('attention-caption');
    const description = status.message + '（共 ' + project.tasks.length + ' 项，已完成 ' + done + ' 项）';
    const label = status.action ? status.message : description;
    if (caption.textContent !== label) caption.textContent = label;
    message.title = description;
    host.classList.toggle('needs-attention', Boolean(status.action));
    button.hidden = !status.action;
    if (!status.action) return;
    button.textContent = status.action;
    if (['error', 'waiting'].includes(project.workflow?.mode)) {
      document.getElementById('workflow-run').hidden = true;
    }
    button.onclick = () => {
      const current = describe(activeProject, setup);
      if (project !== activeProject || current?.type !== status.type || current?.id !== status.id) return;
      if (status.type === 'task') DJWorkflow.openTask(status.id);
      if (status.type === 'stage') openStage(project, status.id);
      if (status.type === 'judge') DJWorkflow.getPatrol()?.openRecords(status.id);
      if (status.type === 'eda-review') openEdaReview();
    };
  }

  root.DJAttention = { paint, describe, cleaningDecision, openStage };
})(globalThis);

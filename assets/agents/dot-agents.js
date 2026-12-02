(function (root) {
  "use strict";

  const characters = {
    probe: {name: "探针", color: "#6983EC", shape: '<circle cx="32" cy="32" r="23"/>'},
    sieve: {name: "清道夫", color: "#F49A56", shape: '<rect x="10" y="11" width="44" height="43" rx="17"/>'},
    scale: {name: "寻迹", color: "#50B797", shape: '<rect x="12" y="9" width="40" height="46" rx="20"/>'},
    ink: {name: "哨兵", color: "#D880A4", shape: '<path d="M10 34C10 18 19 9 33 10c16 0 24 13 22 27-2 15-13 20-27 18C15 54 8 46 10 34Z"/>'},
    lens: {name: "信使", color: "#EABD4D", shape: '<path d="M25 11Q32 5 39 11L53 25Q59 32 53 39L39 53Q32 59 25 53L11 39Q5 32 11 25Z"/>'}
  };

  const sampleRoles = {probe:'数据画像',sieve:'数据清洗',scale:'统计分析',ink:'复核',lens:'交付'};
  for (const [id,role] of Object.entries(sampleRoles)) {
    if (root.DotAgentIdentity) characters[id].name = root.DotAgentIdentity.forRole(role);
    characters[id].role = role;
  }

  const gestures = {
    scoot: {name: "偷偷挪一下", duration: 1100, body: true},
    wobble: {name: "晃晃回神", duration: 1200, body: true},
    doze: {name: "点头打盹", duration: 1800, body: true},
    inspect: {name: "认真瞧瞧", duration: 1300, body: true},
    pop: {name: "有主意了", duration: 900, body: true},
    shy: {name: "被发现了", duration: 1100, body: true},
    blink: {name: "眨眼", duration: 260, body: false},
    "double-blink": {name: "眨两下", duration: 520, body: false},
    wink: {name: "眨一只眼", duration: 560, body: false},
    peek: {name: "探看", duration: 740, body: true},
    "look-left": {name: "看看左边", duration: 820, body: false},
    "look-right": {name: "看看右边", duration: 820, body: false},
    nod: {name: "点点头", duration: 680, body: true},
    tilt: {name: "歪一下", duration: 850, body: true},
    stretch: {name: "伸懒腰", duration: 1040, body: true},
    squish: {name: "鼓一下", duration: 790, body: true},
    hop: {name: "小跳一下", duration: 660, body: true},
    hello: {name: "打招呼", duration: 780, body: true},
    puzzled: {name: "有点疑惑", duration: 880, body: true},
    celebrate: {name: "做好啦", duration: 1040, body: true},
    retry: {name: "再试一次", duration: 860, body: true},
    redo: {name: "重新整理", duration: 900, body: true},
    settle: {name: "轻轻落下", duration: 430, body: true},
    oops: {name: "这里不行", duration: 520, body: true},
    sleepy: {name: "打个盹", duration: 1360, body: true},
    handoff: {name: "电话交接", duration: 2400, body: true},
    surprise: {name: "发现了", duration: 660, body: true},
    proud: {name: "小小得意", duration: 960, body: true}
  };
  const moodNames = {idle: "待命", working: "专注工作", review: "等你确认", paused: "休息一下", error: "遇到问题", done: "完成", dragging: "被拖动"};
  const poses = [
    ...Object.entries(moodNames).map(([id, name]) => ({id: "mood-" + id, name, mood: id})),
    ...Object.entries(gestures).map(([id, gesture]) => ({id, name: gesture.name, gesture: id, duration: gesture.duration}))
  ];
  const preferences = {
    probe: [["inspect", 5], ["pop", 2], ["peek", 4], ["look-left", 3], ["look-right", 3], ["wink", 2], ["tilt", 1], ["puzzled", 1]],
    sieve: [["scoot", 5], ["shy", 2], ["nod", 4], ["squish", 3], ["double-blink", 3], ["stretch", 1], ["look-left", 1]],
    scale: [["doze", 5], ["wobble", 2], ["tilt", 3], ["stretch", 3], ["look-right", 2], ["nod", 1], ["sleepy", 2]],
    ink: [["shy", 4], ["wobble", 3], ["squish", 4], ["stretch", 4], ["hop", 1], ["look-right", 2], ["double-blink", 1]],
    lens: [["inspect", 4], ["pop", 3], ["tilt", 4], ["peek", 2], ["nod", 2], ["wink", 2], ["look-left", 1]]
  };

  // Eye spacing and height carry personality without extra facial decoration.
  const faces = {
    probe: {left:26, right:38, y:32, rx:2.7, ly:4.8, ry:4.8},
    sieve: {left:26, right:38, y:33, rx:2.8, ly:4.6, ry:4.6},
    scale: {left:26, right:38, y:33, rx:2.8, ly:4, ry:4},
    ink: {left:25, right:39, y:33, rx:2.8, ly:4.3, ry:4.3},
    lens: {left:26, right:38, y:32, rx:2.7, ly:4.8, ry:4.8}
  };
  let artworkSequence = 0;
  const shapes = {
    original:{name:'角色原形',svg:null},
    circle:{name:'圆球',svg:'<circle cx="32" cy="32" r="23"/>'},
    square:{name:'软方块',svg:'<rect x="10" y="10" width="44" height="44" rx="14"/>'},
    capsule:{name:'胶囊',svg:'<rect x="13" y="8" width="38" height="48" rx="19"/>'},
    pebble:{name:'鹅卵石',svg:'<path d="M10 34C10 18 19 9 33 10c16 0 24 13 22 27-2 15-13 20-27 18C15 54 8 46 10 34Z"/>'},
    bean:{name:'豆子',svg:'<path d="M11 30C9 12 27 4 40 12c7 4 8 12 12 18 12 18-4 28-20 25C19 55 12 46 11 30Z"/>'},
    drop:{name:'水滴',svg:'<path d="M32 7C25 16 11 25 11 37a21 20 0 0 0 42 0C53 25 39 16 32 7Z"/>'},
    cushion:{name:'软枕',svg:'<path d="M13 11Q32 15 51 11Q48 32 53 52Q32 49 11 53Q15 32 13 11Z"/>'},
    cloud:{name:'云团',svg:'<path d="M16 22C14 10 32 6 38 16c13-7 22 8 16 17 9 14-5 25-17 20-12 9-27 1-25-11C1 35 5 23 16 22Z"/>'}
  };
  function normalizeAppearance(value={}) {
    return {shape:shapes[value.shape]?value.shape:'original',color:/^#[0-9a-f]{6}$/i.test(value.color??'')?value.color:null,
      eyeGap:Math.max(9,Math.min(18,Number(value.eyeGap)||12)),eyeHeight:Math.max(2.5,Math.min(6,Number(value.eyeHeight)||4.6))};
  }
  function getAppearance(id) {
    try {return normalizeAppearance(JSON.parse(root.localStorage?.getItem('dj-dot-appearance:'+id)||'{}'));} catch {return normalizeAppearance();}
  }
  function saveAppearance(id,value) {
    if(!characters[id])throw new Error('Unknown character');
    if(!root.localStorage)throw new Error('Storage unavailable');
    root.localStorage.setItem('dj-dot-appearance:'+id,JSON.stringify(normalizeAppearance(value)));
  }
  const propShapes = {
    phone: '<g class="prop-phone"><path d="M49 24C57 26 57 40 49 43" stroke="#e7dfd3" stroke-width="5"/><rect x="45" y="21" width="8" height="8" rx="3" fill="#fffaf0" stroke="none"/><rect x="45" y="39" width="8" height="8" rx="3" fill="#fffaf0" stroke="none"/><circle cx="56" cy="35" r="3.2" fill="currentColor" stroke="none"/><g class="prop-ring"><path d="M60 26q3 5 0 9" opacity=".6"/></g></g><g class="prop-call-thought"><path d="M11 16c0-5 7-5 7 0 0 2-3 2-3 5m0 3v.1"/></g>',
    keyboard: '<rect x="16" y="48" width="32" height="12" rx="4" fill="#d6d3cd" stroke="none"/><rect x="16" y="46" width="32" height="12" rx="4" fill="#faf9f5" stroke="none"/><path d="M22 50h2m4 0h2m4 0h2m4 0h2M25 54h14" stroke="#b5b3ad" stroke-width="2"/><circle class="prop-hand prop-hand-left" cx="23" cy="45" r="3.5" fill="currentColor" stroke="none"/><circle class="prop-hand prop-hand-right" cx="41" cy="45" r="3.5" fill="currentColor" stroke="none"/>',
    question: '<path class="prop-question" d="M48 13c0-6 9-6 9 0 0 3-4 3-4 6m0 4v.2" stroke-width="2.5"/>',
    lens: '<g class="prop-scan"><path d="m49 44 6 7" stroke="#b7b9bd" stroke-width="5"/><circle cx="44" cy="38" r="7.5" fill="#eaf8ff" stroke="#e4e8ed" stroke-width="3"/><path d="m41 36 2-2" stroke="#fff" stroke-width="2"/><circle cx="52" cy="48" r="3" fill="currentColor" stroke="none"/></g>',
    note: '<g class="prop-paper"><rect x="41" y="37" width="15" height="19" rx="3" fill="#e0dcd3" stroke="none"/><rect x="40" y="35" width="15" height="19" rx="3" fill="#fffaf0" stroke="none"/><path d="M44 41h7m-7 4h5" stroke="#b7b1a4"/><circle cx="41" cy="49" r="3" fill="currentColor" stroke="none"/></g>',
    bulb: '<g class="prop-idea"><path d="M48 18c0-3-3-4-3-8a7 7 0 0 1 14 0c0 4-3 5-3 8Z" fill="#ffe18a" stroke="none"/><path d="M52 18v-5m-2-2 2 2 2-2" stroke="#d6ae54" stroke-width="1.2"/><rect x="48" y="18" width="8" height="5" rx="2" fill="#d6d3cd" stroke="none"/><path d="M48 7q1-2 3-2" stroke="#fff7da" stroke-width="2"/></g>',
    cup: '<g class="prop-cup"><path d="M48 45h3c6 0 6 8 0 8h-3" stroke="#dcd8cf" stroke-width="3"/><path d="M35 43h15v10c0 7-15 7-15 0Z" fill="#fffaf0" stroke="none"/><ellipse cx="42.5" cy="43" rx="7.5" ry="2" fill="#e6dfd0" stroke="none"/><path class="prop-steam" d="M42 37c-3-3 3-3 0-6" stroke="#aaa59c" opacity=".6"/></g>',
    flag: '<g class="prop-flag"><path d="M48 14v26"/><path d="M48 14h13l-4 5 4 5H48" fill="#ffe18a"/><path d="m51 19 2 2 4-4"/></g>',
    repair: '<g class="prop-tool"><path d="m43 48 9-9c-3-6 2-10 6-8l-4 4 3 3 4-4c2 5-3 9-7 7l-9 10Z" fill="#edf0f5"/><circle cx="44" cy="49" r="3" fill="currentColor"/></g>',
    clock: '<g class="prop-clock"><circle cx="51" cy="43" r="8" fill="#fffaf0" stroke="#e0dace" stroke-width="2.5"/><path d="M51 38v5l3 2" stroke="#85847f" stroke-width="1.7"/></g>'
  };
  const gestureProps = {puzzled:'question',tilt:'question',inspect:'lens',peek:'lens',handoff:'phone',redo:'note',pop:'bulb',surprise:'bulb',sleepy:'cup',doze:'cup',celebrate:'flag',proud:'flag',retry:'repair',oops:'repair'};
  const moodProps = {working:'keyboard',review:'note',paused:'cup',error:'repair',done:'flag'};
  function propMarkup(name, color) {
    const materials = {'#fffaf0':'cream','#faf9f5':'cream','#eaf8ff':'glass','#ffe18a':'gold','#edf0f5':'metal','currentColor':'hand'};
    const shape = (propShapes[name] ?? '').replace(/fill="([^"]+)"/g, (attribute,fill) =>
      materials[fill] ? `${attribute} style="fill:var(--prop-${materials[fill]},${fill})"` : attribute);
    return `<g class="dot-prop prop-${name}" style="color:${color}" fill="none" stroke="#343d48" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${shape}</g>`;
  }
  function create(id, override) {
    const appearance = override ? normalizeAppearance(override) : getAppearance(id);
    const original = characters[id];
    const character = original && {...original,color:appearance.color??original.color,shape:shapes[appearance.shape].svg??original.shape};
    if (!character) throw new Error("Unknown Dot Agent: " + id);
    if (!root.document?.createElementNS) throw new Error("DotAgents.create requires a document.");
    const svg = root.document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("shape-rendering", "geometricPrecision");
    svg.setAttribute("viewBox", "0 0 64 64");
    svg.setAttribute("class", "pet-art pet-material-volume");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const face = {...faces[id],left:32-appearance.eyeGap/2,right:32+appearance.eyeGap/2,ly:appearance.eyeHeight,ry:appearance.eyeHeight};
    svg.setAttribute('data-dot-avatar',id);
    const lightId = "dot-light-" + (++artworkSequence);
    const shadeId = "dot-shade-" + artworkSequence;
    const finishes = {
      cream:['#faf8f2','#f5f2eb','#e9e5de'],
      glass:['#edf6f9','#e4eff3','#d5e4ea'],
      gold:['#f6e6ad','#f0da98','#dfc78b'],
      metal:['#f1f2f4','#e9ecf0','#d8dde4'],
      hand:[character.color,character.color,character.color]
    };
    const materialDefs = Object.entries(finishes).map(([name,colors]) => {
      const key = `dot-material-${artworkSequence}-${name}`;
      return `<linearGradient id="${key}" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="${colors[0]}"/><stop offset="${name === 'hand' ? '.22' : '.4'}" stop-color="${colors[1]}"/><stop offset="1" stop-color="${colors[2]}"/></linearGradient>`;
    }).join('');
    svg.setAttribute('style',Object.keys(finishes).map(name => `--material-${name}:url(#dot-material-${artworkSequence}-${name})`).join(';'));
    const eyes = `<ellipse class="pet-eye-left" cx="${face.left}" cy="${face.y}" rx="${face.rx}" ry="${face.ly}"/><ellipse class="pet-eye-right" cx="${face.right}" cy="${face.y}" rx="${face.rx}" ry="${face.ry}"/>`;
    const smile = x => `<path d="M${x-3} ${face.y+1}Q${x} ${face.y-3} ${x+3} ${face.y+1}"/>`;
    svg.innerHTML = `<defs><radialGradient id="${lightId}" cx="28%" cy="18%" r="78%"><stop stop-color="#fff" stop-opacity=".20"/><stop offset=".48" stop-color="#fff" stop-opacity=".07"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><linearGradient id="${shadeId}" x1="0" y1="0" x2=".75" y2="1"><stop offset=".38" stop-color="#162345" stop-opacity="0"/><stop offset="1" stop-color="#162345" stop-opacity=".10"/></linearGradient></defs>` +
      '<g class="pet-body"><g class="pet-silhouette" style="fill:' + character.color + '" fill="' + character.color + '">' + character.shape +
      `</g><g class="pet-volume" fill="url(#${shadeId})">${character.shape}</g><g class="pet-volume" fill="url(#${lightId})">${character.shape}</g><g class="pet-gaze" fill="#202723"><g class="pet-eyes"><g class="pet-eye-dots">` +
      eyes + '</g>' +
      '<g class="pet-eye-arcs" fill="none" stroke="#202723" stroke-width="2.5" stroke-linecap="round">' +
      smile(face.left) + smile(face.right) + '</g></g></g>' +
      ['phone','lens','note','cup','flag','repair'].map(name => propMarkup(name,character.color)).join('') + '</g>' +
      ['keyboard','question','bulb','clock'].map(name => propMarkup(name,character.color)).join('');
    svg.innerHTML = svg.innerHTML.replace('</defs>',materialDefs + '</defs>');
    return svg;
  }

  function createController(options = {}) {
    const random = options.random ?? Math.random;
    const now = options.now ?? (() => root.performance?.now() ?? Date.now());
    const delay = options.setTimeout ?? root.setTimeout.bind(root);
    const cancel = options.clearTimeout ?? root.clearTimeout.bind(root);
    const records = new Map();
    let active = true;
    let reduced = Boolean(options.reducedMotion);
    let destroyed = false;
    let loopTimer = null;
    let nextBodyAt = 0;

    function chance() {
      return Math.max(0, Math.min(.999999, Number(random()) || 0));
    }
    function between(min, max) { return min + chance() * (max - min); }
    function clearGesture(record) {
      if (record.endTimer !== null) cancel(record.endTimer);
      record.endTimer = null;
      record.gesture = null;
      record.priority = -1;
      record.generation++;
      delete record.host.dataset.gesture;
      delete record.host.dataset.gesturePriority;
    }
    function idleInterval(record){
      if(record.mood==='done')return between(10000,18000);
      const ranges={curious:[8000,15000],brisk:[7500,14500],careful:[10000,18000],steady:[11000,19000]};
      return between(...(ranges[record.host.dataset.personality]??[8000,18000]));
    }
    function freshSchedule(record, time) {
      record.nextRandom = time + idleInterval(record);
      record.nextBlink = time + between(1800, 6200);
    }
    function stopLoop() {
      if (loopTimer !== null) cancel(loopTimer);
      loopTimer = null;
    }
    function scheduleLoop() {
      if (destroyed || !active || reduced || !records.size || loopTimer !== null) return;
      loopTimer = delay(() => {
        loopTimer = null;
        tick();
        scheduleLoop();
      }, 600);
    }
    function register(id, host) {
      if (destroyed) return false;
      if (!host?.dataset) throw new Error("Dot Agent host needs a dataset.");
      const persona = host.dataset.pet ?? id;
      if (!characters[persona]) throw new Error("Unknown Dot Agent persona: " + persona);
      const existing = records.get(id);
      if (existing?.host === host) return false;
      if (existing) unregister(id);
      const time = now();
      const record = {id, host, persona, mood: "idle", gesture: null, priority: -1, endTimer: null, generation: 0, lastRandom: null, lastMeaningful: time};
      records.set(id, record);
      host.dataset.pet = persona;
      host.dataset.dotAgent = id;
      host.dataset.dotActive = String(active);
      host.dataset.mood = "idle";
      if (reduced) host.dataset.motion = "reduced";
      else delete host.dataset.motion;
      freshSchedule(record, time);
      scheduleLoop();
      return true;
    }
    function unregister(id) {
      const record = records.get(id);
      if (!record) return false;
      clearGesture(record);
      records.delete(id);
      delete record.host.dataset.dotAgent;
      record.host.dataset.dotActive = "false";
      if (!records.size) stopLoop();
      return true;
    }
    function setMood(id, mood) {
      const record = records.get(id);
      if (!record || !Object.hasOwn(moodNames, mood) || record.mood === mood) return false;
      if (["dragging", "error", "review"].includes(mood) || record.mood === "dragging") clearGesture(record);
      record.mood = mood;
      record.host.dataset.mood = mood;
      if (mood !== "idle") record.lastMeaningful = now();
      return true;
    }
    function play(id, gesture, priority = 2) {
      const record = records.get(id);
      const definition = gestures[gesture];
      if (!record || !definition || destroyed || !active || reduced) return false;
      if (record.mood === "dragging" && priority < 3) return false;
      if ((record.host.dataset.cooperation || record.host.dataset.cooperationEvent) && priority < 2 && !["blink", "double-blink"].includes(gesture)) return false;
      if (record.gesture && record.priority > priority) return false;
      if (record.gesture === gesture && record.priority === priority) return false;
      if (priority === 0 && definition.body && !["idle", "done"].includes(record.mood)) return false;
      if (priority === 0 && definition.body && now() < nextBodyAt) return false;
      clearGesture(record);
      record.gesture = gesture;
      record.priority = priority;
      record.host.dataset.gesture = gesture;
      record.host.dataset.gesturePriority = String(priority);
      const generation = record.generation;
      if (priority > 0) record.lastMeaningful = now();
      if (definition.body) nextBodyAt = now() + 4000;
      record.endTimer = delay(() => {
        if (records.get(id) !== record || generation !== record.generation) return;
        clearGesture(record);
      }, definition.duration);
      return true;
    }
    function choose(record, time) {
      const personalities={
        curious:[['inspect',3],['peek',2],['look-right',3],['look-left',3],['tilt',1],['pop',1],['stretch',1]],
        steady:[['nod',2],['look-right',3],['blink',2],['wobble',1],['stretch',2],['sleepy',1]],
        brisk:[['nod',2],['look-left',3],['peek',2],['scoot',2],['hello',1],['hop',1]],
        careful:[['inspect',3],['double-blink',3],['look-right',3],['shy',1],['tilt',1],['stretch',1]]};
      // Completed work stays settled; completion props belong to the completion event.
      const resting = record.mood === "done" ? [["blink",3],["look-left",2],["look-right",2],["nod",2],["wobble",1],["hello",1],["proud",1]] : personalities[record.host.dataset.personality]??preferences[record.persona];
      const candidates = resting.filter(([gesture]) =>
        gesture !== record.lastRandom && (gesture !== "sleepy" || time - record.lastMeaningful > 25000)
      );
      const total = candidates.reduce((sum, [, weight]) => sum + weight, 0);
      let cursor = chance() * total;
      for (const [gesture, weight] of candidates) {
        cursor -= weight;
        if (cursor < 0) return gesture;
      }
      return candidates.at(-1)?.[0] ?? "blink";
    }
    function tick() {
      const events = [];
      if (destroyed || !active || reduced) return events;
      const time = now();
      for (const record of records.values()) {
        if (record.host.hidden) continue;
        if (time >= record.nextBlink) {
          record.nextBlink = time + between(2600, 7800);
          if (!record.gesture && record.mood !== "dragging") {
            const blink = chance() < .14 ? "double-blink" : "blink";
            if (play(record.id, blink, 0)) events.push({id: record.id, gesture: blink});
          }
        }
        if (time < record.nextRandom || record.gesture || !["idle", "done"].includes(record.mood)) continue;
        const gesture = choose(record, time);
        if (play(record.id, gesture, 0)) {
          record.lastRandom = gesture;
          record.nextRandom = time + idleInterval(record);
          events.push({id: record.id, gesture});
        } else record.nextRandom = time + between(1800, 3400);
      }
      return events;
    }
    function setActive(value) {
      if (destroyed || active === Boolean(value)) return;
      active = Boolean(value);
      stopLoop();
      for (const record of records.values()) {
        clearGesture(record);
        record.host.dataset.dotActive = String(active);
        freshSchedule(record, now());
      }
      scheduleLoop();
    }
    function setReducedMotion(value) {
      if (destroyed || reduced === Boolean(value)) return;
      reduced = Boolean(value);
      stopLoop();
      for (const record of records.values()) {
        clearGesture(record);
        if (reduced) record.host.dataset.motion = "reduced";
        else delete record.host.dataset.motion;
        freshSchedule(record, now());
      }
      scheduleLoop();
    }
    function reset() {
      if (destroyed) return;
      stopLoop();
      nextBodyAt = 0;
      for (const record of records.values()) {
        clearGesture(record);
        record.mood = "idle";
        record.host.dataset.mood = "idle";
        record.lastRandom = null;
        record.lastMeaningful = now();
        freshSchedule(record, now());
      }
      scheduleLoop();
    }
    function destroy() {
      if (destroyed) return;
      stopLoop();
      for (const id of [...records.keys()]) unregister(id);
      destroyed = true;
    }
    function cancelGesture(id, expectedGesture) {
      const record = records.get(id);
      if (!record || expectedGesture && record.gesture !== expectedGesture) return false;
      clearGesture(record);
      return true;
    }
    return {register, unregister, setMood, play, cancelGesture, setActive, setReducedMotion, reset, destroy, tick};
  }

  root.DotAgents = {characters, faces, shapes, normalizeAppearance, getAppearance, saveAppearance, poses, gestures, propShapes, gestureProps, moodProps, propMarkup, create, createController};
})(globalThis);

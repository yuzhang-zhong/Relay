"use strict";

const cast = document.getElementById("cast");
const scene = document.getElementById("scene");
const status = document.getElementById("motion-status");
const toggle = document.getElementById("toggle");
const announcement = document.getElementById("announcement");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const motion = DotAgents.createController({ reducedMotion: reduced.matches });
const cooperation = DotCooperation.createController({motion,onSignal:previewSignal});
const hosts = new Map();
const packets = new Map();
let paused = false;
let cooperationMode = null;
let cooperationSequence = 0;
const poseEntries = [];
let poseTimer = null;
function tickPoses() {
  const now = performance.now();
  if (paused || document.hidden) return;
  for (const entry of poseEntries) {
    if (reduced.matches) {
      entry.host.dataset.gesture = entry.gesture;
      entry.playing = false;
      entry.next = now + 300;
      continue;
    }
    if (!entry.visible) {
      delete entry.host.dataset.gesture;
      entry.playing = false;
      entry.next = now + 300;
      continue;
    }
    if (now < entry.next) continue;
    if (entry.playing) {
      delete entry.host.dataset.gesture;
      entry.playing = false;
      entry.next = now + 1600;
    } else {
      entry.host.dataset.gesture = entry.gesture;
      entry.playing = true;
      entry.next = now + DotAgents.gestures[entry.gesture].duration;
    }
  }
}
const poseObserver = new IntersectionObserver(entries => {
  for (const observed of entries) {
    const entry = poseEntries.find(item => item.host === observed.target);
    if (entry) entry.visible = observed.isIntersecting;
  }
  tickPoses();
});

function node(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

const moodNames = { idle:"待命", working:"工作中", review:"等你确认", paused:"已暂停", error:"出了点问题", done:"完成", dragging:"被抓起" };
for (const character of DotPoseCatalog.characters) {
  const item = node("article", "character");
  const host = node("button", "dot-host");
  host.type = "button";
  host.dataset.pet = character.id;
  host.setAttribute("aria-label", character.name + "，点击打招呼");
  host.append(DotAgents.create(character.id));
  const caption = node("p", "character-state", "待命");
  caption.id = "state-" + character.id;
  const identityText=character.name+' · '+DotAgentIdentity.functionLabel(character.role);
  item.append(host, node("h3", "", identityText), caption);
  const customize=node('button','character-customize','外观');customize.type='button';
  customize.setAttribute('aria-label','自定义'+character.name+'的外观');
  customize.addEventListener('click',()=>DotCustomizer.open(character.id,customize,{name:identityText}));
  item.append(customize);
  cast.append(item);
  motion.register(character.id, host);
  cooperation.register(character.id, host);
  hosts.set(character.id,host);
  host.addEventListener("pointerenter", () => motion.play(character.id, "hello", 1));
  host.addEventListener("focus", () => motion.play(character.id, "hello", 1));
  host.addEventListener("click", () => motion.play(character.id, "wink", 2));
}

function sync() {
  document.body.dataset.previewPaused = String(paused || reduced.matches || document.hidden);
  tickPoses();
  if (poseTimer) { clearInterval(poseTimer); poseTimer = null; }
  if (!paused && !reduced.matches && !document.hidden) poseTimer = setInterval(tickPoses,80);
  for (const {id} of DotPoseCatalog.characters) {
    let mood = scene.value;
    if (cooperationMode === "handoff") mood = id === "probe" ? "done" : id === "sieve" ? "working" : "idle";
    if (cooperationMode === "wait") mood = id === "scale" ? "idle" : "working";
    if (cooperationMode === "finish") mood = "done";
    motion.setMood(id,mood);
    const waiting = ["handoff","wait"].includes(cooperationMode) && id === "scale";
    cooperation.wait(id,waiting ? "sieve" : null,waiting ? -1 : 0);
    document.getElementById("state-" + id).textContent = waiting ? "等" + DotAgents.characters.sieve.name : moodNames[mood];
  }
  motion.setReducedMotion(reduced.matches);
  motion.setActive(!paused && !document.hidden);
  cooperation.setReducedMotion(reduced.matches);
  cooperation.setActive(!paused && !document.hidden);
  if (paused || reduced.matches || document.hidden) clearPackets();
  status.textContent = reduced.matches ? "已跟随系统减少动态" : "";
  toggle.textContent = paused ? "继续动作" : "暂停动作";
  toggle.setAttribute("aria-pressed", String(paused));
  document.getElementById("shuffle").disabled = paused || reduced.matches || scene.value === "dragging" || Boolean(cooperationMode);
  document.getElementById("demo-handoff").disabled = paused || reduced.matches;
  document.getElementById("demo-finish").disabled = paused || reduced.matches;
}

function resetCooperation() {
  cooperation.setScope("gallery-" + (++cooperationSequence));
  clearPackets();
}
function clearPackets() {
  for (const [packet,timer] of packets) { clearTimeout(timer); packet.remove(); }
  packets.clear();
}
function previewSignal(event) {
  if (event.kind !== "handoff" || paused || reduced.matches || document.hidden) return;
  clearPackets();
  const base = cast.getBoundingClientRect();
  const from = hosts.get(event.from).getBoundingClientRect();
  const to = hosts.get(event.to).getBoundingClientRect();
  const packet = node("span","coop-preview-packet");
  packet.setAttribute("aria-hidden","true");
  packet.style.left = from.left-base.left+from.width/2 + "px";
  packet.style.top = from.top-base.top+from.height/2 + "px";
  packet.style.setProperty("--packet-dx",to.left+to.width/2-from.left-from.width/2 + "px");
  packet.style.setProperty("--packet-dy",to.top+to.height/2-from.top-from.height/2 + "px");
  cast.append(packet);
  packets.set(packet,setTimeout(() => {packet.remove(); packets.delete(packet);},event.duration+80));
}
function showCooperation(kind) {
  cooperationMode = kind;
  resetCooperation();
  sync();
  const key = "scene-" + cooperationSequence;
  if (kind === "handoff") cooperation.handoff({from:"probe",to:"sieve",direction:1,key});
  if (kind === "finish") cooperation.finish(["probe","sieve","scale"],key);
}
document.getElementById("demo-handoff").addEventListener("click",() => showCooperation("handoff"));
document.getElementById("demo-wait").addEventListener("click",() => showCooperation("wait"));
document.getElementById("demo-finish").addEventListener("click",() => showCooperation("finish"));
scene.addEventListener("change",() => { cooperationMode=null; resetCooperation(); sync(); });
toggle.addEventListener("click", () => { paused = !paused; sync(); });
document.getElementById("shuffle").addEventListener("click", () => {
  if (paused || reduced.matches) return;
  const ids = DotPoseCatalog.characters.map(character => character.id);
  const gestures = ["wink", "peek", "stretch", "tilt", "squish", "look-left", "look-right", "nod"];
  const id = ids[Math.floor(Math.random() * ids.length)];
  motion.play(id, gestures[Math.floor(Math.random() * gestures.length)], 2);
});

const library = document.getElementById("pose-library");
document.getElementById("finish").addEventListener("change", event => {
  document.body.dataset.finish = event.target.value;
});
for (const character of DotPoseCatalog.characters) {
  const group = node("section", "pose-group");
  const grid = node("div", "pose-grid");
  group.append(node("h3", "", character.name+' · '+DotAgentIdentity.functionLabel(character.role)), grid);
  library.append(group);
  for (const pose of DotPoseCatalog.poses) {
    const cell = node("div", "pose-cell");
    const preview = node("button", "pose-button");
    preview.type = "button";
    preview.setAttribute("aria-label", "预览" + character.name + "的" + pose.name);
    const image = node("span", "pose-live");
    image.dataset.pet = character.id;
    image.dataset.mood = pose.mood ?? "idle";
    if (pose.gesture) {
      poseEntries.push({host:image,gesture:pose.gesture,visible:false,playing:false,next:performance.now()+DotPoseCatalog.poses.indexOf(pose)%5*130});
      poseObserver.observe(image);
    }
    image.style.setProperty("--pose-delay", -(DotPoseCatalog.poses.indexOf(pose) % 5) * .23 + "s");
    image.setAttribute("aria-hidden", "true");
    image.append(DotAgents.create(character.id));
    preview.append(image, node("span", "", pose.name));
    preview.addEventListener("click", () => {
      cooperationMode = null;
      resetCooperation();
      if (pose.mood) {
        scene.value = pose.mood;
        sync();
      } else {
        scene.value = "idle";
        sync();
        motion.play(character.id, pose.gesture, 2);
      }
      announcement.textContent = character.name + " · " + pose.name;
      cast.scrollIntoView({block:"nearest", behavior: reduced.matches ? "auto" : "smooth"});
    });
    const download = node("a", "pose-download", "↓");
    download.href = `svg/${character.id}/${pose.id}.svg`;
    download.download = `${character.id}-${pose.id}.svg`;
    download.setAttribute("aria-label", "下载" + character.name + "的" + pose.name + " SVG");
    cell.append(preview, download);
    grid.append(cell);
  }
}
document.addEventListener("visibilitychange", sync);
reduced.addEventListener("change", sync);
window.addEventListener("pagehide", () => { motion.setActive(false); cooperation.setActive(false); clearPackets(); if(poseTimer)clearInterval(poseTimer); poseTimer=null; });
window.addEventListener("pageshow", sync);
sync();

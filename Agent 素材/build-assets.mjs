import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./agent-identity.js";
import "./dot-agents.js";

const directory = path.dirname(fileURLToPath(import.meta.url));
fs.writeFileSync(path.join(directory,'agent-naming.prompt.md'),globalThis.DotAgentIdentity.namingPrompt+'\n');
const characters = Object.entries(globalThis.DotAgents.characters).map(([id, character]) => ({id, ...character,functionLabel:globalThis.DotAgentIdentity.functionLabel(character.role)}));

const poses = [
  {id:"scoot",name:"偷偷挪一下",gesture:"scoot",angle:-7,dy:-3},
  {id:"wobble",name:"晃晃回神",gesture:"wobble",angle:2},
  {id:"doze",name:"点头打盹",gesture:"doze",angle:7,dy:3,left:.4,right:.4},
  {id:"inspect",name:"认真瞧瞧",gesture:"inspect",angle:-3,gazeY:-2},
  {id:"pop",name:"有主意了",gesture:"pop",dy:-4,left:3.8,right:3.8},
  {id:"shy",name:"被发现了",gesture:"shy",sy:.9,sx:1.06,gazeX:-2},
  { id: "idle", name: "待命", mood: "idle" },
  { id: "blink", name: "眨眼", gesture: "blink", left: .35, right: .35 },
  { id: "wink", name: "单眼眨", gesture: "wink", left: .4 },
  { id: "curious", name: "好奇", gesture: "peek", left: 1.6, right: 3.4, angle: -4, dy: -1 },
  { id: "look-left", name: "左顾", gesture: "look-left", gazeX: -2.5 },
  { id: "look-right", name: "右盼", gesture: "look-right", gazeX: 2.5 },
  { id: "thinking", name: "思考", gesture: "tilt", left: 1.8, right: 1.8, angle: 4, gazeY: -1 },
  { id: "working", name: "专注", mood: "working", left: 1.7, right: 1.7, sy: .97, gazeY: 1 },
  { id: "review", name: "等你确认", mood: "review", gazeX: -2.4, dy: -1.5 },
  { id: "paused", name: "暂停", mood: "paused", left: 1.25, right: 1.25, gazeY: 1 },
  { id: "sleepy", name: "犯困", gesture: "sleepy", left: .5, right: .5, sy: .95, gazeY: 2, dy: 1 },
  { id: "puzzled", name: "疑惑", gesture: "puzzled", left: 1.2, right: 3.4, angle: -6 },
  { id: "error", name: "出错", mood: "error", left: 1.3, right: 2.1, gazeY: 3, angle: -7, dy: 1 },
  { id: "retry", name: "振作", gesture: "retry", left: 1.4, right: 1.4, sx: .94, sy: 1.07 },
  { id: "done", name: "开心", mood: "done", happy: true, dy: -2 },
  { id: "stretch", name: "伸懒腰", gesture: "stretch", sx: .9, sy: 1.12, gazeY: -1 },
  { id: "squish", name: "鼓一下", gesture: "squish", sx: 1.11, sy: .88, left: 1.6, right: 1.6 },
  { id: "dragging", name: "抓起", mood: "dragging", sx: .94, sy: 1.08, gazeY: 1.8 },
  { id: "settle", name: "落地", gesture: "settle", sx: 1.09, sy: .91, left: .8, right: .8 },
  { id: "handoff", name: "交接", gesture: "handoff", angle: 4, gazeX: 2 },
  { id: "hello", name: "招呼", gesture: "hello", left: 3.1, right: 3.1, dy: -2 },
  { id: "redo", name: "返工", gesture: "redo", sx: .96, sy: 1.03, gazeX: -1 }
];

function eyePath(cx, cy, ry, happy, rx) {
  if (happy) return `M${cx-rx} ${cy+1.1}Q${cx} ${cy-3.1} ${cx+rx} ${cy+1.1}L${cx+rx-.7} ${cy+2}Q${cx} ${cy-1.1} ${cx-rx+.7} ${cy+2}Z`;
  return `M${cx-rx} ${cy}a${rx} ${ry} 0 1 0 ${rx*2} 0a${rx} ${ry} 0 1 0 -${rx*2} 0Z`;
}

function svgFor(character, pose) {
  const matrix = `translate(${pose.dx ?? 0} ${pose.dy ?? 0}) translate(32 32) rotate(${pose.angle ?? 0}) scale(${pose.sx ?? 1} ${pose.sy ?? 1}) translate(-32 -32)`;
  const gx = pose.gazeX ?? 0;
  const gy = pose.gazeY ?? 0;
  const face = globalThis.DotAgents.faces[character.id];
  const leftHeight = pose.left == null ? face.ly : face.ly * pose.left / 3.3;
  const rightHeight = pose.right == null ? face.ry : face.ry * pose.right / 3.3;
  const api = globalThis.DotAgents;
  const prop = api.gestureProps[pose.gesture] ?? api.moodProps[pose.mood];
  const accessory = prop ? api.propMarkup(prop,character.color).replace('<g class="prop-call-thought">','<g class="prop-call-thought" display="none">') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" role="img" aria-label="${character.name} · ${pose.name}"><g id="body" transform="${matrix}"><g id="shape" fill="${character.color}">${character.shape}</g><g id="gaze" transform="translate(${gx} ${gy})" fill="#202723"><path id="eye-left" d="${eyePath(face.left,face.y,leftHeight,pose.happy,face.rx)}"/><path id="eye-right" d="${eyePath(face.right,face.y,rightHeight,pose.happy,face.rx)}"/></g></g>${accessory}</svg>`;
}

const files = [];
for (const character of characters) {
  const folder = path.join(directory, "svg", character.id);
  fs.mkdirSync(folder, { recursive: true });
  for (const pose of poses) {
    const relative = `svg/${character.id}/${pose.id}.svg`;
    fs.writeFileSync(path.join(directory, relative), svgFor(character, pose));
    files.push({ character: character.id, pose: pose.id, file: relative });
  }
}

const manifest = { version: 1, characters, poses, files };
fs.writeFileSync(path.join(directory, "manifest.json"), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(directory, "dot-pose-catalog.js"), `"use strict";\nglobalThis.DotPoseCatalog = ${JSON.stringify(manifest)};\n`);

const width = 110 + poses.length * 88;
const height = 74 + characters.length * 100;
const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="white"/><g fill="#555" font-family="Segoe UI,Microsoft YaHei UI,sans-serif" font-size="12">`];
poses.forEach((pose,index) => parts.push(`<text x="${154+index*88}" y="33" text-anchor="middle">${pose.name}</text>`));
characters.forEach((character,index) => {
  const top = 52 + index * 100;
  parts.push(`<text x="18" y="${top+30}">${character.name}</text><text x="18" y="${top+49}" font-size="10" fill="#777">${character.functionLabel}</text>`);
  poses.forEach((pose,column) => {
    const inner = svgFor(character, pose).replace(/^<svg[^>]*>/," ").replace(/<\/svg>$/," ");
    parts.push(`<g transform="translate(${122+column*88} ${top})">${inner}</g>`);
  });
});
parts.push("</g></svg>");
fs.writeFileSync(path.join(directory,"expression-sheet.svg"),parts.join(""));
const preview = ['idle','working','handoff','sleepy'];
const compact = ['<svg xmlns="http://www.w3.org/2000/svg" width="800" height="536" viewBox="0 0 800 536"><rect width="800" height="536" fill="#fff"/>'];
characters.forEach((character,col) => {
  compact.push(`<text x="${80+col*160}" y="30" fill="#64686c" font-family="Microsoft YaHei UI,sans-serif" font-size="12" text-anchor="middle">${character.name} · ${character.functionLabel}</text>`);
  preview.forEach((id,row) => {
    const pose = poses.find(item => item.id === id);
    const svg = svgFor(character,pose).replace(/^<svg[^>]*>/,'').replace(/<\/svg>$/,'');
    compact.push(`<g transform="translate(${32+col*160} ${48+row*120}) scale(1.5)">${svg}</g>`);
  });
});
compact.push('</svg>');
fs.writeFileSync(path.join(directory,'character-preview.svg'),compact.join(''));
console.log(`Generated ${files.length} editable SVG expressions for ${characters.length} characters.`);

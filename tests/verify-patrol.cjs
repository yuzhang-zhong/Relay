const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');
const sandbox={setTimeout,clearTimeout,AbortController,console};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/patrol-judge.js'),'utf8'),sandbox);const api=sandbox.DJPatrol;
function project(){return {id:'test',roles:{probe:'探针',sieve:'清道夫'},tasks:[{id:'inspect',title:'检查输入',lane:'probe',state:'done',needs:[]},{id:'clean',title:'清洗数据',lane:'sieve',state:'done',needs:['inspect']}],workflow:{source:'local-demo',inputs:[],results:{inspect:{id:'inspect-v1',version:1,content:'检查记录',format:'text',status:'complete'},clean:{id:'clean-v1',version:1,content:'a,b\n1,2',format:'csv',status:'complete',inputVersions:{inspect:1},data:{dataset:{headers:['a','b'],rows:[['1','2']]},rowCount:1}}}}};}
const p=project();let result=api.localReview({project:p,task:p.tasks[1],result:p.workflow.results.clean});assert.equal(result.verdict,'pass');assert.equal(result.source,'local-rule');assert(result.evidence.some(text=>text.includes('v1')));
p.workflow.results.clean.inputVersions.inspect=0;result=api.localReview({project:p,task:p.tasks[1],result:p.workflow.results.clean});assert.equal(result.verdict,'needs-rework');assert(result.checks.find(item=>item.code==='version:inspect'&&item.status==='fail'));
p.workflow.results.clean.inputVersions.inspect=1;p.workflow.results.clean.data.rowCount=3;assert.equal(api.localReview({project:p,task:p.tasks[1],result:p.workflow.results.clean}).verdict,'needs-rework');
p.workflow.results.clean.data.rowCount=1;p.workflow.results.clean.data.dataset.rows=[['1']];assert.equal(api.localReview({project:p,task:p.tasks[1],result:p.workflow.results.clean}).verdict,'needs-rework');
assert.equal(api.localReview({project:p,task:p.tasks[0],result:{version:1,content:'',status:'complete'}}).verdict,'needs-rework');
assert.equal(api.localReview({project:p,task:p.tasks[0],result:{version:1,content:'{invalid',format:'json',status:'complete'}}).verdict,'needs-rework');
assert.equal(api.localReview({project:p,task:p.tasks[0],result:{version:1,content:'离线草稿',status:'draft',acceptedByUserAt:'today',checks:[{passed:false,label:'内容待确认'}]}}).verdict,'blocked');
assert.throws(()=>api.validateVerdict({verdict:'pass',summary:'ok',evidence:[],issues:[],nextAction:'继续',target:'agent'}));
assert.throws(()=>api.validateVerdict({verdict:'needs-rework',summary:'bad',evidence:['x'],issues:[],nextAction:'重做',target:'agent'}));
assert.equal(api.validateVerdict({verdict:'pass',summary:'ok',evidence:['输入版本匹配'],issues:[],nextAction:'继续',target:'agent'}).source,'api');
const state=api.ensureState(project());state.autoRework=true;const invalid={verdict:'needs-rework',issues:['坏了']};assert(api.canAutoRetry(state,'clean',invalid));state.autoRetries.clean=1;assert(!api.canAutoRetry(state,'clean',invalid));
assert.notEqual(api.resultKey({version:1,content:'a'}),api.resultKey({version:2,content:'a'}));assert.notEqual(api.resultKey({version:1,content:'a',data:{rowCount:1}}),api.resultKey({version:1,content:'a',data:{rowCount:2}}));
const boardRect={left:0,top:0,right:600,bottom:500},candidateRect={left:220,top:180,right:360,bottom:260,width:140,height:80};
assert.equal(api.hitTestTask({x:230,y:200},boardRect,[{id:'clean',rect:candidateRect}]),'clean');
assert.equal(api.hitTestTask({x:380,y:220},boardRect,[{id:'clean',rect:candidateRect}]),'clean');
assert.equal(api.hitTestTask({x:400,y:220},boardRect,[{id:'clean',rect:candidateRect}]),null);
assert.equal(api.hitTestTask({x:601,y:200},boardRect,[{id:'clean',rect:{...candidateRect,right:620}}]),null);
assert.equal(api.walkingDuration(800),11765);assert.equal(api.walkingDuration(1600),23529);assert.equal(api.walkingDuration(2),0);assert.equal(api.walkingDuration(20),360);
assert.equal(api.mayTeleport({verdict:'pass',issues:[],evidence:['ok']},1000),false);assert.equal(api.mayTeleport({verdict:'needs-rework',issues:['输出为空'],evidence:['正文 0 字符']},500),true);assert.equal(api.mayTeleport({verdict:'needs-rework',issues:[],evidence:[]},500),false);
assert(api.artwork().includes('patrol-eye-dots'));assert(api.artwork().includes('patrol-notebook'));assert(api.artwork().includes('patrol-book-page'));assert(!api.artwork().includes('patrol-pointer'));assert(!api.artwork().includes('patrol-flashlight'));
console.log('PASS local checks: missing/empty output, stale dependency, JSON, row count, schema, accepted drafts, revision fingerprints, evidence and retry ceiling.');

class Element{
  constructor(tag,document){this.tagName=tag;this.ownerDocument=document;this.dataset={};this.style={setProperty(){}};this.children=[];this.listeners={};this.open=false;this.attributes={};this.clientWidth=600;this.clientHeight=500;}
  append(...items){for(const item of items){if(item){item.parentElement=this;this.children.push(item);}}}
  insertBefore(item){this.append(item)}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(item=>item!==this)}
  replaceChildren(...items){this.children=[];this.append(...items)}
  setAttribute(name,value){this.attributes[name]=String(value)}
  addEventListener(name,fn){this.listeners[name]=fn}
  removeEventListener(name){delete this.listeners[name]}
  getBoundingClientRect(){return{left:0,top:0,right:100,bottom:100,width:600,height:500}}
  querySelector(){return null}
  showModal(){this.open=true}close(){this.open=false}
}
function environment(){const doc={hidden:false,events:{},createElement(tag){return new Element(tag,this)},createTextNode(text){return{textContent:text}},addEventListener(name,fn){this.events[name]=fn},removeEventListener(name){delete this.events[name]}};doc.body=new Element('body',doc);const board=new Element('div',doc);doc.body.append(board);let id=0;const timers=new Map();return{doc,board,timers,setTimeout(fn,ms){const key=++id;timers.set(key,{fn,ms});return key},clearTimeout(key){timers.delete(key)}};}
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
(async()=>{
 const env=environment(),live=project(),events=[];
 const patrol=api.create({...env,project:live,onEvent:event=>events.push(event)});patrol.setReducedMotion(true);await flush();
 assert.equal(patrol.getState().records.length,2);assert.equal(live.workflow.judgeMessages.length,2);assert(events.some(event=>event.type==='judge-message'));patrol.sync();await flush();assert.equal(patrol.getState().records.length,2,'Do not re-review same version');
 live.workflow.results.clean={...live.workflow.results.clean,id:'clean-v2',version:2,content:'a,b\n2,3'};patrol.sync();await flush();assert.equal(patrol.getState().records.length,3);
 patrol.destroy();assert.equal(env.timers.size,0);assert.equal(env.doc.body.children.length,1);assert.equal(env.board.children.length,0);
 const envDrop=environment(),dropProject=project(),dropEvents=[];envDrop.board.getBoundingClientRect=()=>({...boardRect,width:600,height:500});
 const cards=new Map(dropProject.tasks.map((task,index)=>{const node=new Element('button',envDrop.doc);node.getBoundingClientRect=()=>index?candidateRect:{left:70,top:100,right:180,bottom:170,width:110,height:70};return[task.id,node]}));
 const owner=new Element('button',envDrop.doc);owner.getBoundingClientRect=()=>({left:300,top:180,right:344,bottom:224,width:44,height:44});
 const drop=api.create({...envDrop,project:dropProject,getTaskElement:id=>cards.get(id),getAgentElement:()=>owner,onEvent:event=>dropEvents.push(event)});drop.setReducedMotion(true);await flush();assert.equal(drop.getState().records.length,2);
 assert.equal(envDrop.board.children[0].style.left,'350px');assert.equal(envDrop.board.children[0].style.top,'190px');assert.equal(dropEvents.filter(event=>event.type==='judge-encounter').length,2);assert(dropEvents.filter(event=>event.type==='judge-encounter').every(event=>event.side===1&&event.reducedMotion));
 const judge=envDrop.board.children[0];judge.listeners.pointerdown({button:0,pointerId:1,clientX:30,clientY:80});judge.listeners.pointermove({pointerId:1,clientX:280,clientY:220,preventDefault(){}});assert.equal(cards.get('clean').dataset.patrolTarget,'true');
 judge.listeners.pointerup({type:'pointerup',pointerId:1,clientX:280,clientY:220});await flush();assert.equal(drop.getState().records.length,3,'Drop explicitly rechecks an already reviewed version');assert.equal(drop.getState().records[0].taskId,'clean');assert.equal(drop.getState().records[0].manual,true);assert.equal(drop.getTarget(),null);assert(dropEvents.some(event=>event.type==='judge-targeted'&&event.taskId==='clean'));assert.equal(dropEvents.filter(event=>event.type==='judge-encounter').length,3,'One encounter per actual inspection, including explicit repeated inspection');
 assert.notEqual(drop.getState().records[0].id,drop.getState().records[1].id,'Manual repeat keeps an independent record');
 dropProject.tasks[1].state='todo';delete dropProject.workflow.results.clean;assert(drop.requestReview('clean'));await flush();assert.equal(drop.getState().records.length,3,'Pending target must not fabricate a verdict');assert.equal(drop.getTarget(),'clean');
 dropProject.tasks[1].state='done';dropProject.workflow.results.clean={id:'clean-v2',version:2,content:'再次清洗',format:'text',status:'complete',inputVersions:{inspect:1}};drop.sync();await flush();assert.equal(drop.getState().records.length,4);assert.equal(drop.getState().records[0].version,2);assert.equal(drop.getTarget(),null);
 const count=drop.getState().records.length;judge.listeners.pointerdown({button:0,pointerId:2,clientX:30,clientY:80});judge.listeners.pointermove({pointerId:2,clientX:280,clientY:220,preventDefault(){}});judge.listeners.pointercancel({type:'pointercancel',pointerId:2,clientX:280,clientY:220});await flush();assert.equal(drop.getState().records.length,count,'Cancelled drag does not trigger review');assert.equal(cards.get('clean').dataset.patrolTarget,undefined);assert.equal(drop.requestReview('missing'),false);drop.destroy();assert.equal(envDrop.timers.size,0);
 const env2=environment(),pending=project();pending.workflow.source='api';pending.tasks=pending.tasks.slice(0,1);let resolveFetch;
 const late=api.create({...env2,project:pending,fetch:()=>new Promise(resolve=>{resolveFetch=resolve})});late.setReducedMotion(true);await flush();late.destroy();resolveFetch({ok:true,json:async()=>({output:{verdict:'pass',summary:'ok',evidence:['证据'],issues:[],nextAction:'继续',target:'agent'}})});await flush();assert.equal(pending.workflow.judge.records.length,0,'Late API result must not write after destroy');assert.equal(env2.timers.size,0);
 const env3=environment(),bad=project();bad.tasks=bad.tasks.slice(0,1);bad.workflow.results.inspect.content='';bad.workflow.judge={enabled:true,autoRework:true,records:[],reviewed:{},autoRetries:{}};let retries=0;
 const auto=api.create({...env3,project:bad,onRework(){retries++;bad.tasks[0].state='todo';return true}});auto.setReducedMotion(true);await flush();assert.equal(retries,1);bad.tasks[0].state='done';bad.workflow.results.inspect.version=2;auto.sync();await flush();assert.equal(retries,1,'No automatic rework loop');auto.destroy();
 const envHidden=environment(),hiddenProject=project(),requests=[];hiddenProject.workflow.source='api';hiddenProject.tasks=hiddenProject.tasks.slice(0,1);
 const failureEnv=environment(),failureProject=project();failureProject.workflow.source='api';failureProject.tasks=failureProject.tasks.slice(0,1);const failurePatrol=api.create({...failureEnv,project:failureProject,fetch:async()=>{throw Error('network failed')}});failurePatrol.setReducedMotion(true);await flush();assert.equal(failurePatrol.getState().records[0].verdict,'blocked','Failed real review cannot fall back to a passing verdict');failurePatrol.destroy();
 const hiddenPatrol=api.create({...envHidden,project:hiddenProject,fetch:()=>new Promise(resolve=>requests.push(resolve))});hiddenPatrol.setReducedMotion(true);await flush();envHidden.doc.hidden=true;envHidden.doc.events.visibilitychange();requests[0]({ok:true,json:async()=>({output:{verdict:'pass',summary:'旧请求',evidence:['依据'],issues:[],nextAction:'继续',target:'agent'}})});await flush();assert.equal(hiddenPatrol.getState().records.length,1,'Background review completes without being cancelled');
 envHidden.doc.hidden=false;envHidden.doc.events.visibilitychange();await flush();assert.equal(requests.length,1);assert.equal(hiddenPatrol.getState().records.length,1);assert.equal(hiddenPatrol.getState().records[0].summary,'旧请求');hiddenPatrol.destroy();
 const dwellEnv=environment(),dwellProject=project(),dwellEvents=[];
 const dwelling=api.create({...dwellEnv,project:dwellProject,onEvent:event=>dwellEvents.push(event)}),dwellToken=dwellEnv.board.children[0];
 const runTimer=async ms=>{const entry=[...dwellEnv.timers].find(([,timer])=>timer.ms===ms);assert(entry,'Missing timer '+ms);dwellEnv.timers.delete(entry[0]);entry[1].fn();await flush();};
 await runTimer(360);await runTimer(520);
 assert.equal(dwelling.getState().records.length,1,'Conclusion commits before visual hold');assert.equal(dwellToken.dataset.state,'pass');assert.equal(dwellToken.children[0].hidden,true,'Routine automatic passes stay quiet');assert.equal(dwellEnv.board.children[1].textContent,'');assert([...dwellEnv.timers.values()].some(timer=>timer.ms===1600));
 dwelling.sync();await flush();assert.equal(dwellEvents.filter(event=>event.type==='judge-encounter').length,1,'Next review cannot interrupt visual hold');
 await runTimer(5500);assert.equal(dwellToken.dataset.travel,'','Autonomous wandering is blocked during conclusion hold');
 await runTimer(1600);assert.equal(dwellToken.dataset.state,'inspecting','Next review resumes after hold without pretend walking in place');assert.equal(dwellToken.children[0].hidden,true,'Routine walking and checks stay quiet');
 dwelling.destroy();assert.equal(dwellEnv.timers.size,0);
 const dragDwellEnv=environment(),single=project();single.tasks=single.tasks.slice(0,1);const dragDwell=api.create({...dragDwellEnv,project:single});
 for(const ms of [360,520]){const entry=[...dragDwellEnv.timers].find(([,timer])=>timer.ms===ms);assert(entry);dragDwellEnv.timers.delete(entry[0]);entry[1].fn();await flush();}
 let prevented=false;dragDwellEnv.board.children[0].listeners.pointerdown({button:0,pointerId:3,clientX:30,clientY:80,preventDefault(){prevented=true}});assert(prevented);assert(![...dragDwellEnv.timers.values()].some(timer=>timer.ms===1600),'Dragging immediately cancels the visual hold');assert.equal(dragDwell.getState().records.length,1,'Cancelling decoration keeps committed result');dragDwell.destroy();
 const faultEnv=environment(),faultProject=project(),faultEvents=[];faultProject.tasks=faultProject.tasks.slice(0,1);faultProject.workflow.results.inspect.content='';const faultOwner=new Element('button',faultEnv.doc);faultOwner.getBoundingClientRect=()=>({left:300,top:180,right:344,bottom:224,width:44,height:44});
 const fault=api.create({...faultEnv,project:faultProject,getAgentElement:()=>faultOwner,onEvent:event=>faultEvents.push(event)});assert.equal(faultEnv.board.children[0].dataset.travel,'alert');assert.equal(faultEvents[0].type,'judge-alert');assert(faultEvents[0].evidence.some(value=>value.includes('0 字符')));assert.equal(faultEnv.board.children[0].children[0].hidden,false);assert(faultEnv.board.children[0].attributes['aria-label'].includes(faultEvents[0].reason));
 for(const ms of [260,380,520]){const entry=[...faultEnv.timers].find(([,timer])=>timer.ms===ms);assert(entry,'Fault arrival timer '+ms);faultEnv.timers.delete(entry[0]);entry[1].fn();await flush();if(ms===260)assert.equal(faultEnv.board.children[0].dataset.travel,'teleport');}
 assert.equal(fault.getState().records[0].verdict,'needs-rework');fault.destroy();assert.equal(faultEnv.timers.size,0);
 const waitingEnv=environment(),waitingProject=project(),waitingEvents=[];waitingProject.tasks=waitingProject.tasks.slice(0,1);waitingProject.tasks[0].state='todo';delete waitingProject.workflow.results.inspect;
 const waitPatrol=api.create({...waitingEnv,project:waitingProject,onEvent:event=>waitingEvents.push(event)});waitPatrol.requestReview('inspect');assert.equal(waitPatrol.getState().records.length,0);
 const waitingToken=waitingEnv.board.children[0],feedback=waitingToken.children[0];
 assert.equal(feedback.hidden,false);assert.match(waitingToken.attributes['aria-label'],/检查输入 · 等待产物/);
 // Result arrives while the waiting arrival is still in flight. It must not interrupt or double-emit.
 waitingProject.tasks[0].state='done';waitingProject.workflow.results.inspect={id:'inspect-v1',version:1,content:'检查产物',status:'complete'};waitPatrol.sync();
 for(const ms of [360,520]){const entry=[...waitingEnv.timers].find(([,timer])=>timer.ms===ms);assert(entry);waitingEnv.timers.delete(entry[0]);entry[1].fn();await flush();}
 assert.equal(waitingEvents.filter(event=>event.type==='judge-encounter').length,1);assert.equal(waitingEvents.find(event=>event.type==='judge-encounter').waiting,true);assert.equal(waitPatrol.getState().records.length,1);
 assert.equal(feedback.hidden,false);assert.match(waitingToken.attributes['aria-label'],/检查输入 · 本地检查通过/);
 const expiry=[...waitingEnv.timers].find(([,timer])=>timer.ms===5100);assert(expiry);expiry[1].fn();assert.equal(feedback.hidden,true);assert.match(waitingToken.attributes['aria-label'],/查看记录/);waitPatrol.destroy();
 const roamEnv=environment(),roamProject=project();roamProject.tasks=roamProject.tasks.slice(0,1);roamProject.tasks[0].state='doing';roamEnv.board.clientWidth=2400;roamEnv.board.getBoundingClientRect=()=>({left:0,top:0,right:2400,bottom:500,width:2400,height:500});const farCard=new Element('button',roamEnv.doc);farCard.getBoundingClientRect=()=>({left:1550,top:200,right:1650,bottom:260,width:100,height:60});
 const roam=api.create({...roamEnv,project:roamProject,getTaskElement:()=>farCard});const roamToken=roamEnv.board.children[0];const tickRoam=()=>{const item=[...roamEnv.timers].find(([,timer])=>timer.ms===5500);assert(item);roamEnv.timers.delete(item[0]);item[1].fn();};
 roamToken.listeners.pointerenter();tickRoam();assert.notEqual(roamToken.dataset.travel,'walk','Hover blocks new idle roaming');roamToken.listeners.pointerleave();tickRoam();assert.equal(roamToken.dataset.travel,'walk');const walkTimer=[...roamEnv.timers].find(([,timer])=>timer.ms>5500);assert(walkTimer,'Long walks keep natural speed');tickRoam();assert(roamEnv.timers.has(walkTimer[0]),'Roaming tick does not replace unfinished walk');assert.equal(roamToken.dataset.travel,'walk');
 roamToken.getBoundingClientRect=()=>({left:300,top:150,right:354,bottom:204,width:54,height:54});roamToken.listeners.pointerdown({button:0,pointerId:8,clientX:327,clientY:177,preventDefault(){}});roamToken.listeners.pointermove({pointerId:8,clientX:337,clientY:187,preventDefault(){}});assert.equal(roamToken.style.left,'337px','Grabbing mid-walk starts from rendered position, not far destination');assert.equal(roamToken.style.top,'187px');roam.destroy();
 console.log('PASS controller: version deduplication, agent messages, reduced-motion semantic checks, destroy cleanup, stale API cancellation and one automatic retry.');
 console.log('PASS targeted patrol: bounded hit testing, drag/drop re-review, unique record IDs, no-output waiting, resumed target, pointer cancellation and visibility isolation.');
 console.log('PASS encounter hold: immediate conclusion commit, 1600ms visual pause, no wander/next-review interruption, immediate drag cancellation and text-selection prevention.');
 console.log('PASS friendly patrol: distance-based walking, hover and long-walk protection, evidence-driven alert/teleport only, no-result arrival encounter race guard and avatar/notebook artwork.');
})().catch(error=>{console.error(error);process.exitCode=1});

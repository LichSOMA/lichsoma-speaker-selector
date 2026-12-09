import test from 'node:test';
import assert from 'node:assert/strict';
import {createNarratorController} from '../scripts/lichsoma-narrator-controller.js';
globalThis.foundry={applications:{api:{ApplicationV2:class{}}}};
const {createActorGridController}=await import('../scripts/lichsoma-speaker-grid.js');
const {ActorEmotions}=await import('../scripts/lichsoma-actor-emotions.js');

test('separate feature instances never share mutable state',()=>{
 const a=createActorGridController({}),b=createActorGridController({});
 a.state.actors.push('A');a.state.folderStates.set('folder',false);
 assert.deepEqual(b.state.actors,[]);assert.equal(b.state.folderStates.size,0);
 const n=createNarratorController({}),other=createNarratorController({});
 n.state.modeActive=true;assert.equal(other.state.modeActive,false);
});

test('grid moves preserve empty interior slots, swap order and save snapshots',()=>{
 const writes=[],grid=createActorGridController({SETTINGS:{ACTOR_GRID_ACTORS:'actorGridActors'}});
 globalThis.game={settings:{set:(_id,key,value)=>{assert.equal(key,'actorGridActors');writes.push(value);}}};
 grid.state.actors=['A',null,'B'];grid._updateActorGridWindow=()=>{};grid._updateSpeakerDropdown=()=>{};
 const drop=(actor,from,to)=>grid._handleGridDrop({preventDefault(){},currentTarget:{dataset:{slot:String(to)},classList:{remove(){}}},dataTransfer:{getData:key=>key==='text/plain'?actor:from}});
 drop('A','0',4);assert.deepEqual(grid.state.actors,[null,null,'B',null,'A']);
 drop('B','2',4);assert.deepEqual(grid.state.actors,[null,null,'A',null,'B']);
 const prior=writes.at(-1);drop('B','4',4);assert.equal(writes.length,2);assert.notStrictEqual(prior,grid.state.actors);
});

test('a valid saved grid does not write on load and retains holes',()=>{
 const saved=['A',null,'B'],grid=createActorGridController({SETTINGS:{ACTOR_GRID_ACTORS:'actorGridActors'},_getSpeakerSelectorElement:()=>null});
 globalThis.game={actors:new Map([['A',{}],['B',{}]]),settings:{get:()=>saved,set(){throw Error('Unexpected migration');}}};
 const original=setTimeout;globalThis.setTimeout=()=>{};
 try{grid._loadActorGridData();assert.deepEqual(grid.state.actors,saved);assert.notStrictEqual(grid.state.actors,saved);}finally{globalThis.setTimeout=original;}
});

test('grid emotion labels still use the existing emotion service',()=>{
 const option={},dropdown={value:'actor:A',querySelector:()=>option},classes=new Set();
 const selector={querySelector:q=>q==='.speaker-dropdown'?dropdown:{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}}};
 const grid=createActorGridController({_getSpeakerSelectorElement:()=>selector});
 globalThis.game={actors:new Map([['A',{id:'A',name:'Agent'}]]),user:{character:null}};
 const original=ActorEmotions.getSavedEmotion;ActorEmotions.getSavedEmotion=()=>({emotionName:'Calm'});
 try{grid._updateActorOptionInDropdown('A');assert.equal(option.textContent,'Agent(Calm)');assert.ok(classes.has('active'));}finally{ActorEmotions.getSavedEmotion=original;}
});

test('terminal drag preview reads the theme and is removed after its bitmap is captured',()=>{
 const grid=createActorGridController({});let dragImage,queued;
 const element=()=>({append(){},remove(){this.removed=true;}});
 globalThis.game={settings:{get:()=> 'retro-terminal'},actors:new Map([['A',{name:'Agent'}]])};
 globalThis.document={createElement:element,body:{append(){}}};
 const original=setTimeout;globalThis.setTimeout=fn=>{queued=fn;};
 try{grid._setActorDragPreview({currentTarget:{querySelector:()=>null},dataTransfer:{setDragImage:image=>dragImage=image}},'A');assert.strictEqual(dragImage,grid.state.dragPreview);queued();assert.equal(grid.state.dragPreview,null);assert.equal(dragImage.removed,true);}finally{globalThis.setTimeout=original;}
});

test('narrator hook and keyboard registration are idempotent per controller',()=>{
 const events=[],hooks=[];globalThis.document={addEventListener:(...args)=>events.push(args)};globalThis.Hooks={on:name=>hooks.push(name)};
 const controller=createNarratorController({});
 controller._setupNarratorKeyboardShortcut();controller._setupNarratorKeyboardShortcut();
 controller._setupNarratorSynchronization();controller._setupNarratorSynchronization();
 assert.equal(events.length,1);assert.equal(events[0][0],'keydown');assert.deepEqual(hooks,['updateUser','createChatMessage']);
});

test('narrator interruption cancels every active typing timer',()=>{
 const controller=createNarratorController({}),cleared=[];
 Object.assign(controller.state,{typingInterval:10,typingCompleteTimeout:11,fadeTimeout:12});
 const interval=clearInterval,timeout=clearTimeout;globalThis.clearInterval=id=>cleared.push(id);globalThis.clearTimeout=id=>cleared.push(id);
 try{controller._clearNarratorTypingTimers();controller._clearNarratorTypingTimers();assert.deepEqual(cleared,[10,11,12]);for(const key of ['typingInterval','typingCompleteTimeout','fadeTimeout'])assert.equal(controller.state[key],null);}finally{globalThis.clearInterval=interval;globalThis.clearTimeout=timeout;}
});

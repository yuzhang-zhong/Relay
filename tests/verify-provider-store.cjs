'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {createProviderStore}=require('../desktop/provider-store.cjs');
// This cipher is a deterministic test double, not the product credential implementation.
const testKey=crypto.randomBytes(32);
const safeStorage={isEncryptionAvailable:()=>true,encryptString(value){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',testKey,iv);const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);},decryptString(value){const decipher=crypto.createDecipheriv('aes-256-gcm',testKey,value.subarray(0,12));decipher.setAuthTag(value.subarray(12,28));return Buffer.concat([decipher.update(value.subarray(28)),decipher.final()]).toString('utf8');}};
async function setup(options={}){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'relay-providers-')),file=path.join(dir,'providers.json');const store=createProviderStore({file,safeStorage,env:{},...options});await store.load();return {store,file};}
test('Encrypted credentials survive reopening; views and persistence contain no raw keys',async()=>{
  const {store,file}=await setup(),secret='test-openai-secret-123';
  const result=await store.update({provider:'openai',key:secret,model:'gpt-example'});
  assert.equal(result.openai.configured,true);assert.equal(result.openai.keySource,'saved');assert.ok(!JSON.stringify(result).includes(secret));
  assert.ok(!JSON.stringify(store.view()).includes(secret));assert.ok(!(await fs.readFile(file,'utf8')).includes(secret));
  const reopened=createProviderStore({file,safeStorage,env:{}});await reopened.load();assert.equal(reopened.getConfig('openai').key,secret);assert.equal(reopened.getConfig('openai').model,'gpt-example');
  const mutable=reopened.getConfig('openai');mutable.key='changed';assert.equal(reopened.getConfig('openai').key,secret);
  await reopened.update({provider:'openai',key:'',model:'gpt-next'});assert.equal(reopened.getConfig('openai').key,secret);
});
test('Provider environment keys and defaults are isolated; clear prevents environment fallback',async()=>{
  const env={OPENAI_API_KEY:'test-openai-env',ANTHROPIC_API_KEY:'test-claude-env',GEMINI_API_KEY:'test-google-env',OPENAI_MODEL:'gpt-env',ANTHROPIC_MODEL:'claude-env',GEMINI_MODEL:'gemini-env',DJBOARD_API_KEY:'test-compatible-env',DJBOARD_API_BASE_URL:'http://localhost:9311/v1'};
  const {store,file}=await setup({env,legacyModel:()=> 'legacy-model'});
  assert.equal(store.getConfig('openai').key,env.OPENAI_API_KEY);assert.equal(store.getConfig('anthropic').model,'claude-env');assert.equal(store.getConfig('google').key,env.GEMINI_API_KEY);assert.equal(store.getConfig('api').base,env.DJBOARD_API_BASE_URL);assert.equal(store.getConfig('api').model,'legacy-model');assert.equal(store.view().openai.keySource,'environment');
  await store.update({provider:'openai',clearKey:true});assert.equal(store.view().openai.configured,false);assert.equal(store.getConfig('anthropic').key,env.ANTHROPIC_API_KEY);
  const reopened=createProviderStore({file,safeStorage,env});await reopened.load();assert.equal(reopened.getConfig('openai').key,'');
  await reopened.update({provider:'openai',key:'replacement'});assert.equal(reopened.view().openai.keySource,'saved');
});
test('Missing encryption refuses secret writes without exposing secrets or losing existing config',async()=>{
  const {store,file}=await setup({safeStorage:{isEncryptionAvailable:()=>false}});await store.update({provider:'google',model:'gemini-example'});
  await assert.rejects(store.update({provider:'google',key:'private-fixture'}),e=>e.code==='KEY_STORAGE_UNAVAILABLE'&&!e.message.includes('private-fixture'));
  assert.equal(store.getConfig('google').model,'gemini-example');assert.ok(!(await fs.readFile(file,'utf8')).includes('private-fixture'));
});
test('Invalid patches, unsafe URLs and secret-bearing URLs are rejected with redacted errors',async()=>{
  const {store}=await setup();const secret='test-secret-123456';
  const invalid=[null,[],{provider:'codex'},{provider:'openai',unknown:1},{provider:'openai',model:'model\nflag'},{provider:'openai',key:'a b'},{provider:'openai',clearKey:'yes'},{provider:'openai',key:secret,clearKey:true},{provider:'api',base:'http://remote.example/v1'},{provider:'api',base:'https://user:password@example.com/v1'},{provider:'api',base:'https://example.com/v1?key=secret'},{provider:'api',base:'file:///config'},{provider:'api',key:secret,base:'https://example.com/'+secret}];
  for(const patch of invalid)await assert.rejects(store.update(patch),e=>e.status===400&&!e.message.includes(secret));
  await store.update({provider:'api',key:secret});await assert.rejects(store.update({provider:'api',base:'https://example.com/'+secret}));assert.equal(store.getConfig('api').base,'https://api.openai.com/v1');
});
test('Concurrent provider patches remain independent and queued failures do not poison later writes',async()=>{
  const {store,file}=await setup();await Promise.all([store.update({provider:'openai',key:'openai-fixture'}),store.update({provider:'google',key:'google-fixture',model:'gemini-example'}),store.update({provider:'openai',model:'gpt-example'})]);
  const reopened=createProviderStore({file,safeStorage,env:{}});await reopened.load();assert.equal(reopened.getConfig('openai').key,'openai-fixture');assert.equal(reopened.getConfig('openai').model,'gpt-example');assert.equal(reopened.getConfig('google').model,'gemini-example');
  await assert.rejects(store.update({provider:'wrong'}));await store.update({provider:'anthropic',model:'claude-example'});assert.equal(store.getConfig('anthropic').model,'claude-example');
});
test('Unreadable saved credentials do not silently use environment credentials',async()=>{
  const {store,file}=await setup();await store.update({provider:'openai',key:'original-fixture'});
  const reopened=createProviderStore({file,env:{OPENAI_API_KEY:'other-fixture'},safeStorage:{isEncryptionAvailable:()=>true,decryptString(){throw Error('cipher-error');}}});await reopened.load();assert.equal(reopened.getConfig('openai').key,'');assert.equal(reopened.view().openai.configured,false);
});
test('Invalid environment URLs cannot redirect credentials to a fallback host; corrupted stores fail closed',async()=>{
  const {store,file}=await setup({env:{DJBOARD_API_KEY:'private-fixture',DJBOARD_API_BASE_URL:'http://untrusted.example/v1'}});
  assert.equal(store.view().api.configured,false);assert.throws(()=>store.getConfig('api'),/API 地址无效/);
  await fs.writeFile(file,'{broken');const reopened=createProviderStore({file,safeStorage,env:{OPENAI_API_KEY:'environment-fixture'}});await reopened.load();assert.equal(reopened.getConfig('openai').key,'');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const cfg=script.slice(script.indexOf('const API_CONFIG_KEY'),script.indexOf('const STORAGE_KEY'));
const map=new Map(),calls=[];
const sandbox={URL,localStorage:{getItem:k=>map.get(k)||null},fetch:async(url,options)=>{calls.push({url,options});return Response.json({tmdb:true,omdb:true})}};
vm.createContext(sandbox);
vm.runInContext(cfg+'\nthis.validateGateway=validateGateway;this.gatewayFetch=gatewayFetch;this.getGateway=getGateway;',sandbox);
test('whole client script parses; no provider credentials/direct provider endpoints',()=>{
 new vm.Script(script);assert.doesNotMatch(html,/TMDB_API_KEY|OMDB_API_KEY|api\.themoviedb\.org|omdbapi\.com/);
 assert.match(html,/const STORAGE_KEY='movieSeriesTracker_multi_v1'/);
 assert.match(html,/const SCHEMA_VERSION=8/);
});
test('rejects wrong or dangerous Worker URLs',()=>{
 for(const url of ['http://cineitv-api.abc.workers.dev','https://evil.example','https://cineitv-api.abc.workers.dev/path','https://cineitv-api.abc.workers.dev?x=y','https://attacker@cineitv-api.abc.workers.dev']){
  assert.throws(()=>sandbox.validateGateway({url,token:'a'.repeat(48)}))
 }
});
test('access code travels only in header to configured HTTPS worker',async()=>{
 const config=sandbox.validateGateway({url:'https://cineitv-api.abc.workers.dev/',token:'a'.repeat(48)});
 map.set('cineitv_secure_gateway_v1',JSON.stringify(config));
 await sandbox.gatewayFetch('/tmdb/search/multi',{query:'Título & otro',page:1});
 const c=calls.at(-1),url=new URL(c.url);
 assert.equal(url.origin,'https://cineitv-api.abc.workers.dev');
 assert.equal(url.searchParams.get('query'),'Título & otro');assert.ok(!c.url.includes(config.token));
 assert.equal(c.options.headers.Authorization,'Bearer '+config.token);
 assert.equal(c.options.redirect,'error');
 await assert.rejects(sandbox.gatewayFetch('//evil.example'),/Ruta inválida/);
});

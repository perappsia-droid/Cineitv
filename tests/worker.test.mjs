import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../worker/worker.mjs';
const origin='https://perappsia-droid.github.io';
const token='a'.repeat(48);
const env={TMDB_API_KEY:'synthetic-tmdb-key',OMDB_API_KEY:'synthetic-omdb-key',CINEITV_ACCESS_TOKEN:token};
const calls=[];
const upstream=async (url,options)=>{
 calls.push({url:new URL(url),options});
 if(url.hostname==='api.themoviedb.org') return Response.json({id:11,results:[]});
 return Response.json({Response:'True',imdbID:'tt0076759'});
};
const req=(path,headers={},method='GET')=>new Request('https://cineitv-api.example.workers.dev'+path,{method,headers:{Origin:origin,Authorization:'Bearer '+token,...headers}});
test('rejects missing/wrong access code and untrusted origin',async()=>{
 for(const r of [req('/tmdb/movie/11',{Authorization:''}),req('/tmdb/movie/11',{Authorization:'Bearer '+'b'.repeat(48)})]){
  assert.equal((await handle(r,env,upstream)).status,401)
 }
 assert.equal((await handle(req('/tmdb/movie/11',{Origin:'https://evil.example'}),env,upstream)).status,403);
 assert.equal(calls.length,0);
});
test('CORS limited to allowed origin; preflight does not contact provider',async()=>{
 const r=await handle(req('/tmdb/movie/11',{'Access-Control-Request-Method':'GET'},'OPTIONS'),env,upstream);
 assert.equal(r.status,204);assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);assert.equal(calls.length,0);
});
test('restricts routes, methods, parameters and credentials',async()=>{
 for(const path of ['/tmdb/account/123','/tmdb/movie/11?api_key=bad','/tmdb/search/multi?query=one&query=two','/omdb?t=x&url=https%3A%2F%2Fexample.com','/tmdb/movie/11?language=unknown','/tmdb/../../omdb']){
   assert.equal((await handle(req(path),env,upstream)).status,400,path)
 }
 assert.equal((await handle(req('/tmdb/movie/11',{},'POST'),env,upstream)).status,405);
 assert.equal(calls.length,0);
});
test('all supported paths forward server credentials and no user authorization',async()=>{
 for(const path of ['/tmdb/search/multi?query=Asesinatos&language=es-ES&page=1','/tmdb/movie/11?language=es-ES','/tmdb/tv/11?language=en-US','/tmdb/tv/11/season/1?language=es-ES','/tmdb/movie/11/images','/tmdb/tv/11/images','/tmdb/tv/11/season/1/episode/2/images','/omdb?t=Star%20Wars&y=1977&plot=full']){
  const result=await handle(req(path),env,upstream);assert.equal(result.status,200,path);
  const c=calls.at(-1),omdb=path.startsWith('/omdb');
  assert.equal(c.url.hostname,omdb?'www.omdbapi.com':'api.themoviedb.org');
  assert.equal(c.url.searchParams.get(omdb?'apikey':'api_key'),omdb?env.OMDB_API_KEY:env.TMDB_API_KEY);
  assert.equal(c.options.redirect,'error');
  assert.equal(c.options.headers.Authorization,undefined);
  assert.ok(!(await result.text()).includes('synthetic-'));
 }
});
test('health validates both actual provider identities',async()=>{
 const r=await handle(req('/health'),env,upstream);
 assert.deepEqual(await r.json(),{tmdb:true,omdb:true});
 const missing=await handle(req('/health'),{...env,OMDB_API_KEY:''},upstream);
 assert.deepEqual(await missing.json(),{tmdb:true,omdb:false});
});
test('provider errors are sanitized',async()=>{
 const result=await handle(req('/tmdb/movie/11'),env,async()=>new Response('synthetic-tmdb-key',{status:401}));
 assert.equal(result.status,502);assert.ok(!(await result.text()).includes('synthetic-tmdb-key'));
 const om=await handle(req('/omdb?t=Star%20Wars'),env,async()=>Response.json({Response:'False',Error:'synthetic-omdb-key'}));
 assert.ok(!(await om.text()).includes('synthetic-omdb-key'));
});

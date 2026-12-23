// CineiTV private read-only gateway. Secret values are configured in Cloudflare.
const APP_ORIGIN = 'https://perappsia-droid.github.io';
const TOKEN = /^[A-Za-z0-9._~+/-]{32,128}$/;
const ID = '[1-9][0-9]{0,9}';
const NUMBER = '(?:0|[1-9][0-9]{0,4})';
const TITLE_PATH = new RegExp('^/tmdb/(movie|tv)/'+ID+'(?:/images)?$');
const SEASON_PATH = new RegExp('^/tmdb/tv/'+ID+'/season/'+NUMBER+'$');
const EP_IMAGES = new RegExp('^/tmdb/tv/'+ID+'/season/'+NUMBER+'/episode/'+ID+'/images$');

function reply(origin, status, data, extra={}) {
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin', 'X-Content-Type-Options':'nosniff',...extra};
  if(origin===APP_ORIGIN) headers['Access-Control-Allow-Origin']=APP_ORIGIN;
  return new Response(data===null?null:JSON.stringify(data),{status,headers});
}

async function authorized(request, env) {
  const expected=env.CINEITV_ACCESS_TOKEN;
  const supplied=request.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
  if(!TOKEN.test(expected||'')||!TOKEN.test(supplied)) return false;
  const enc=new TextEncoder();
  const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',enc.encode(expected)),crypto.subtle.digest('SHA-256',enc.encode(supplied))]);
  if(typeof crypto.subtle.timingSafeEqual==='function')return crypto.subtle.timingSafeEqual(a,b);
  // Standard Web Crypto fallback (also used by the local tests).
  const x=new Uint8Array(a),y=new Uint8Array(b);
  let difference=0; for(let i=0;i<x.length;i++)difference|=x[i]^y[i]; return difference===0;
}

function allowedParams(params,allowed) {
  const seen=new Set();
  for(const [key] of params) {
    if(!allowed.includes(key)||seen.has(key))return false;
    seen.add(key);
  }
  return true;
}

function upstreamFor(url,env) {
  const path=url.pathname, q=url.searchParams;
  if(path==='/omdb'){
    if(!allowedParams(q,['t','y','plot'])||!(q.get('t')||'').trim()||q.get('t').length>300||!['full','short'].includes(q.get('plot')||'full')||
       (q.get('y')&&!/^\d{4}$/.test(q.get('y'))))return null;
    if(!env.OMDB_API_KEY)return {unconfigured:true};
    const target=new URL('https://www.omdbapi.com/');
    target.searchParams.set('t',q.get('t'));
    if(q.get('y'))target.searchParams.set('y',q.get('y'));
    target.searchParams.set('plot',q.get('plot')||'full');
    target.searchParams.set('apikey',env.OMDB_API_KEY);
    return {target,provider:'omdb'};
  }
  const search=path==='/tmdb/search/multi';
  const details=TITLE_PATH.test(path)||SEASON_PATH.test(path)||EP_IMAGES.test(path);
  if(!search&&!details)return null;
  if(!allowedParams(q,search?['query','language','page']:['language']))return null;
  if(q.has('language')&&!['es-ES','en-US'].includes(q.get('language')))return null;
  if(search&&(!(q.get('query')||'').trim()||q.get('query').length>300||
    (q.has('page')&&!/^(?:[1-9]|[1-4][0-9]|50)$/.test(q.get('page')))))return null;
  if(!env.TMDB_API_KEY)return {unconfigured:true};
  const target=new URL('https://api.themoviedb.org/3'+path.slice('/tmdb'.length));
  for(const [key,value] of q)target.searchParams.set(key,value);
  if(search)target.searchParams.set('include_adult','false');
  target.searchParams.set('api_key',env.TMDB_API_KEY);
  return {target,provider:'tmdb'};
}

async function providerJson(target,provider,fetcher){
  try{
    const response=await fetcher(target,{method:'GET',headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
    if(!response.ok)return {status:response.status===429?429:502,error:provider+' unavailable'};
    const data=await response.json();
    if(!data||typeof data!=='object')return {status:502,error:provider+' invalid response'};
    if(provider==='omdb'&&data.Response==='False'){
      // Never send provider error text (it may contain credential details).
      return {status:200,data:{Response:'False',Error:'No result or provider unavailable'}};
    }
    return {status:200,data};
  }catch{return {status:502,error:provider+' unavailable'}}
}

async function health(env,fetcher){
  let tmdb=false,omdb=false;
  if(env.TMDB_API_KEY){
    const t=new URL('https://api.themoviedb.org/3/movie/11');t.searchParams.set('api_key',env.TMDB_API_KEY);
    const r=await providerJson(t,'tmdb',fetcher);tmdb=r.status===200&&r.data?.id===11;
  }
  if(env.OMDB_API_KEY){
    const t=new URL('https://www.omdbapi.com/');t.searchParams.set('i','tt0076759');t.searchParams.set('apikey',env.OMDB_API_KEY);
    const r=await providerJson(t,'omdb',fetcher);omdb=r.status===200&&r.data?.Response==='True'&&r.data?.imdbID==='tt0076759';
  }
  return {tmdb,omdb};
}

export async function handle(request,env,fetcher=fetch){
  const origin=request.headers.get('Origin');
  // Origin alone is not authorization. A strong secret is also required.
  if(origin!==APP_ORIGIN)return reply(origin,403,{error:'Origin not allowed'});
  if(request.method==='OPTIONS'){
    if(request.headers.get('Access-Control-Request-Method')!=='GET')return reply(origin,405,{error:'Method not allowed'});
    return reply(origin,204,null,{'Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Authorization','Access-Control-Max-Age':'600'});
  }
  if(request.method!=='GET')return reply(origin,405,{error:'Method not allowed'});
  if(!await authorized(request,env))return reply(origin,401,{error:'Access denied'});
  const url=new URL(request.url);
  if(url.pathname==='/health'&&!url.search)return reply(origin,200,await health(env,fetcher));
  const upstream=upstreamFor(url,env);
  if(!upstream)return reply(origin,400,{error:'Request not allowed'});
  if(upstream.unconfigured)return reply(origin,503,{error:'Provider not configured'});
  const result=await providerJson(upstream.target,upstream.provider,fetcher);
  return reply(origin,result.status,result.data??{error:result.error});
}

export default {fetch(request,env){return handle(request,env)}};

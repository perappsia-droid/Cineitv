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

// Google Identity Services: validate signed ID tokens; only the configured Gmail is authorized.
const GOOGLE_ID=/^[0-9]+-[A-Za-z0-9_-]+[.]apps[.]googleusercontent[.]com$/;
const GOOGLE_JWKS='https://www.googleapis.com/oauth2/v3/certs';
const SESSION_SECONDS=30*24*60*60;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
function googleReady(env){return GOOGLE_ID.test(env.GOOGLE_CLIENT_ID||'')&&/^[^\s@]+@gmail[.]com$/i.test(env.CINEITV_GOOGLE_EMAIL||'')&&TOKEN.test(env.CINEITV_ACCESS_TOKEN||'')}
const b64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
function unb64(input){if(!/^[A-Za-z0-9_-]+$/.test(input))throw new Error('Invalid token');return Uint8Array.from(atob(input.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(input.length/4)*4,'=')),c=>c.charCodeAt(0))}
const decodePart=input=>JSON.parse(dec.decode(unb64(input)));
let cachedKeys=null,keysUntil=0;
async function googleKeys(fetcher){
  if(cachedKeys&&Date.now()<keysUntil)return cachedKeys;
  const res=await fetcher(GOOGLE_JWKS,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!res.ok)throw new Error('Google unavailable');
  const data=await res.json(); if(!Array.isArray(data.keys))throw new Error('Google unavailable');
  const maxAge=Number(/max-age=(\d+)/i.exec(res.headers.get('Cache-Control')||'')?.[1]||300);
  cachedKeys=data.keys;keysUntil=Date.now()+Math.max(0,Math.min(maxAge,3600))*1000;
  return cachedKeys;
}
async function verifyGoogle(token,env,fetcher){
  if(!googleReady(env)||typeof token!=='string'||token.length>8192)return false;
  const parts=token.split('.');if(parts.length!==3)return false;
  const [head,payload,sig]=parts,header=decodePart(head),claims=decodePart(payload),now=Math.floor(Date.now()/1000);
  if(header.alg!=='RS256'||typeof header.kid!=='string'||!header.kid||!['accounts.google.com','https://accounts.google.com'].includes(claims.iss)||claims.aud!==env.GOOGLE_CLIENT_ID||
    (claims.azp&&claims.azp!==env.GOOGLE_CLIENT_ID)||!Number.isInteger(claims.exp)||claims.exp<=now||!Number.isInteger(claims.iat)||claims.iat>now+60||claims.iat<now-600||
    (claims.nbf!==undefined&&(!Number.isInteger(claims.nbf)||claims.nbf>now+60))||claims.email_verified!==true||typeof claims.email!=='string'||claims.email.toLowerCase()!==env.CINEITV_GOOGLE_EMAIL.toLowerCase()||typeof claims.sub!=='string'||!claims.sub)return false;
  const key=(await googleKeys(fetcher)).find(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
  if(!key)return false;
  const imported=await crypto.subtle.importKey('jwk',key,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5',imported,unb64(sig),enc.encode(head+'.'+payload))
}
async function sessionKey(env){
  // Domain-separated signing key; changing the Google client, email or access secret invalidates sessions.
  const material=await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(['CineiTV Google session v1',env.CINEITV_ACCESS_TOKEN,env.GOOGLE_CLIENT_ID,env.CINEITV_GOOGLE_EMAIL.toLowerCase()])));
  return crypto.subtle.importKey('raw',material,{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
}
async function issueSession(env){
  const iat=Math.floor(Date.now()/1000),exp=iat+SESSION_SECONDS;
  const payload=b64url(enc.encode(JSON.stringify({iat,exp,jti:crypto.randomUUID()})));
  const message='g1.'+payload;
  const signature=await crypto.subtle.sign('HMAC',await sessionKey(env),enc.encode(message));
  return {token:message+'.'+b64url(signature),expiresAt:exp*1000}
}
async function verifySession(token,env){
  if(!googleReady(env)||typeof token!=='string'||token.length>512)return false;
  try{
    const [prefix,payload,sig,...rest]=token.split('.'); if(prefix!=='g1'||!payload||!sig||rest.length)return false;
    if(!await crypto.subtle.verify('HMAC',await sessionKey(env),unb64(sig),enc.encode(prefix+'.'+payload)))return false;
    const {iat,exp}=decodePart(payload),now=Math.floor(Date.now()/1000);
    return Number.isInteger(iat)&&Number.isInteger(exp)&&iat<=now+60&&exp===iat+SESSION_SECONDS&&exp>now;
  }catch{return false}
}
async function googleLogin(request,origin,env,fetcher){
  if(!googleReady(env))return reply(origin,503,{error:'Google access not configured'});
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return reply(origin,400,{error:'Invalid request'});
  try{
    if(Number(request.headers.get('Content-Length')||0)>10000)return reply(origin,400,{error:'Invalid request'});
    const body=await request.text();if(body.length>10000)return reply(origin,400,{error:'Invalid request'});
    const {credential}=JSON.parse(body);
    if(!await verifyGoogle(credential,env,fetcher))return reply(origin,401,{error:'Google account not authorized'});
    return reply(origin,200,await issueSession(env));
  }catch{return reply(origin,401,{error:'Google login could not be verified'})}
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
    const method=request.headers.get('Access-Control-Request-Method');
    if(method!=='GET'&&!(method==='POST'&&new URL(request.url).pathname==='/auth/google'))return reply(origin,405,{error:'Method not allowed'});
    return reply(origin,204,null,{'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'600'});
  }
  const url=new URL(request.url);
  if(request.method==='GET'&&url.pathname==='/auth/config'&&!url.search)return reply(origin,googleReady(env)?200:503,googleReady(env)?{clientId:env.GOOGLE_CLIENT_ID}:{error:'Google access not configured'});
  if(request.method==='POST'&&url.pathname==='/auth/google'&&!url.search)return googleLogin(request,origin,env,fetcher);
  if(request.method!=='GET')return reply(origin,405,{error:'Method not allowed'});
  const supplied=request.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
  const validSession=await verifySession(supplied,env);
  if(!validSession&&(env.CINEITV_GOOGLE_ONLY==='true'||!await authorized(request,env)))return reply(origin,401,{error:'Access denied'});
  if(url.pathname==='/health'&&!url.search)return reply(origin,200,await health(env,fetcher));
  const upstream=upstreamFor(url,env);
  if(!upstream)return reply(origin,400,{error:'Request not allowed'});
  if(upstream.unconfigured)return reply(origin,503,{error:'Provider not configured'});
  const result=await providerJson(upstream.target,upstream.provider,fetcher);
  return reply(origin,result.status,result.data??{error:result.error});
}

export default {fetch(request,env){return handle(request,env)}};

const requestOptions = { credentials: 'same-origin', cache: 'no-store', redirect: 'error' };

export async function checkNativeLoginSession({ transport = fetch, signal } = {}) {
  try {
    const r = await transport('/api/v1/staff/workspaces', { ...requestOptions, method: 'GET', signal });
    if (r.status !== 200) return false;
    return Array.isArray((await r.json())?.workspaces);
  } catch { return false; }
}

export async function nativePasswordLogin(email, password, { transport = fetch, signal } = {}) {
  if (typeof email !== 'string' || typeof password !== 'string') return 'invalid_input';
  const normalized = email.trim();
  if (!normalized || normalized.length > 254 || !password || new TextEncoder().encode(password).length > 256) return 'invalid_input';
  try {
    const r = await transport('/pilot/staff/login', {
      ...requestOptions, method: 'POST', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalized, password }),
    });
    if (r.status === 401) return 'invalid_credentials';
    if (r.status === 429) return 'rate_limited';
    if (r.status === 200 && (await r.json())?.authenticated === true) return 'authenticated';
    return 'unavailable';
  } catch { return 'unavailable'; }
}

const socialProviderEndpoints=Object.freeze({
 google:'https://accounts.google.com/o/oauth2/v2/auth',
 microsoft:'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
 apple:'https://appleid.apple.com/auth/authorize'
});
export async function listNativeSocialProviders({transport=fetch,signal}={}){
 try{
  const r=await transport('/auth/providers',{...requestOptions,method:'GET',signal});
  if(r.status!==200)return [];
  const list=(await r.json())?.providers;
  return Array.isArray(list)?[...new Set(list.filter(x=>typeof x==='string'&&Object.hasOwn(socialProviderEndpoints,x)))]:[];
 }catch{return [];}
}
export async function startNativeSocialProvider(provider,{transport=fetch,signal}={}){
 if(!Object.hasOwn(socialProviderEndpoints,provider))return null;
 try{
  const r=await transport('/auth/start/'+provider,{...requestOptions,method:'POST',signal});
  if(r.status!==200)return null;
  const result=(await r.json())?.authorizeUrl;
  if(typeof result!=='string'||result.length>4096)return null;
  const url=new URL(result);
  if(url.username||url.password||url.hash||url.origin+url.pathname!==socialProviderEndpoints[provider])return null;
  return url.href;
 }catch{return null;}
}

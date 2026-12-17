const fail=code=>Object.assign(new Error(code),{code});
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);
// Require an approved Google secondary calendar ID; reject primary aliases and email IDs.
export const isCalendarSecondaryDestination=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,220}@group\.calendar\.google\.com$/.test(v);

export async function checkCalendarProvider({target,getAccessToken,fetchImpl=globalThis.fetch}){
 const {companyId,credentialRef,calendarId}=target??{};
 if(!target||Object.keys(target).length!==3||!id(companyId)||!id(credentialRef)||!isCalendarSecondaryDestination(calendarId)||
    typeof getAccessToken!=='function'||typeof fetchImpl!=='function')throw fail('CALENDAR_PREFLIGHT_CONFIG');
 let credential;
 try{credential=await getAccessToken({companyId,credentialRef});}catch{throw fail('CALENDAR_PREFLIGHT_OAUTH');}
 const token=credential?.accessToken;
 if(credential?.companyId!==companyId||credential.credentialRef!==credentialRef||
    typeof token!=='string'||!token||token.length>10000||/[\r\n\0]/.test(token))throw fail('CALENDAR_PREFLIGHT_OAUTH');
 let value;
 try{
  const url='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendarId)+'/events?'+
   new URLSearchParams({fields:'kind,accessRole',maxResults:'1'});
  const response=await fetchImpl(url,{
   method:'GET',headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error();
  const raw=await response.text();if(raw.length>4096)throw Error();
  value=JSON.parse(raw);
  if(!value||Object.keys(value).length!==2||value.kind!=='calendar#events'||typeof value.accessRole!=='string')throw Error();
 }catch{throw fail('CALENDAR_PREFLIGHT_PROVIDER');}
 if(value.accessRole!=='owner')throw fail('CALENDAR_PREFLIGHT_ACCESS');
 return {kind:'calendar',status:'provider_checked',secondaryDestinationVerified:true,ownerRoleVerified:true,
  identityVerified:false,writeVerified:false,activated:false};
}

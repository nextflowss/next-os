// Isolated candidate composition only. No runtime, DB, provider or readiness side effects.
import {createNativeInstitutionalSurface,loadNativeInstitutionalAssets} from './native-institutional-surface.mjs';

const hosts=new Set(['www.nextflowss.com','nextflowss.com']);
const pages=['/','/sobre','/clientes','/trabalhos','/produtos'];
const routes=[...pages,'/next-logo-black.webp','/next-logo-white.webp',
 '/api/v1/public/site/portfolio','/api/v1/public/site/catalog'];
const assetPattern='^/nextos-site/assets/[A-Za-z0-9_-]+[.](js|css)$';
const sensitiveHeaders=['Authorization','Cookie','Proxy-Authorization'];
const disabled=()=>null;

export function institutionalIngressRule({enabled=false,host}={}){
 if(enabled===false)return disabled();
 if(enabled!==true||!hosts.has(host))throw Error('INSTITUTIONAL_INGRESS_INVALID');
 const paths=routes.map(path=>'Path(`'+path+'`)');
 return 'Host(`'+host+'`) && (Method(`GET`) || Method(`HEAD`)) && ('+
  [...paths,'PathRegexp(`'+assetPattern+'`)'].join(' || ')+')';
}

// The file provider can receive this fragment only in separately isolated QA.
// No priority, public entrypoint, live resolver, target host or networking is assumed.
export function institutionalIngressPlan({enabled=false,host}={}){
 const rule=institutionalIngressRule({enabled,host});
 if(!rule)return null;
 return {
  rule, passHostHeader:true, upstream:{protocol:'https',serverName:host,insecureSkipVerify:false},
  requestHeaderRemovals:Object.fromEntries(sensitiveHeaders.map(name=>[name,''])),
  responseHeaderRemovals:{'Set-Cookie':''},
 };
}

export async function prepareInstitutionalCandidate({enabled=false,origin,dist,approvedProjection}={}){
 if(enabled===false)return null;
 if(enabled!==true||!dist)throw Error('INSTITUTIONAL_INGRESS_INVALID');
 const host=typeof origin==='string'&&origin.startsWith('https://')?origin.slice(8):null;
 const ingress=institutionalIngressPlan({enabled,host});
 const surface=createNativeInstitutionalSurface({origin,assets:await loadNativeInstitutionalAssets(dist),approvedProjection});
 return Object.freeze({ingress,surface});
}

// Explicit mount adapter; a NON-MATCH never handles the existing request. The
// caller remains responsible for preserving ownership and avoiding duplicate mounts.
export function tryInstitutionalCandidate(candidate,req,res){
 if(!candidate||!['GET','HEAD'].includes(req.method))return false;
 const target=String(req.url??'');
 const path=target.split('?',1)[0];
 if(!(routes.includes(path)||new RegExp(assetPattern).test(path)))return false;
 candidate.surface.handle(req,res);
 return true;
}

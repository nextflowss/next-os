// Offline File-provider fragment for a separate isolated proxy only.
import {institutionalIngressPlan} from './native-institutional-ingress.mjs';
import {pathToFileURL} from 'node:url';

const qa='nextos-institutional-qa';
const ca='/run/nextos-institutional-qa/root-ca.pem';
const q=JSON.stringify;

export function renderInstitutionalQaTraefik({enabled=false,host,upstreamPort}={}){
 const plan=institutionalIngressPlan({enabled,host});
 if(!plan)return null;
 if(!Number.isInteger(upstreamPort)||upstreamPort<49152||upstreamPort>65535)
  throw Error('INSTITUTIONAL_QA_LOOPBACK_PORT_INVALID');
 return [
  '# Isolated QA only: never load in the production File provider.',
  '[http.routers.'+qa+']',
  '  rule = '+q(plan.rule),
  '  entryPoints = ['+q(qa)+']',
  '  service = '+q(qa),
  '  middlewares = ['+q(qa)+']',
  '[http.routers.'+qa+'.tls]',
  '[http.services.'+qa+'.loadBalancer]',
  '  passHostHeader = '+plan.passHostHeader,
  '  serversTransport = '+q(qa),
  '[[http.services.'+qa+'.loadBalancer.servers]]',
  '  url = '+q('https://127.0.0.1:'+upstreamPort),
  '[http.serversTransports.'+qa+']',
  '  serverName = '+q(plan.upstream.serverName),
  '  insecureSkipVerify = '+plan.upstream.insecureSkipVerify,
  '  rootCAs = ['+q(ca)+']',
  '[http.middlewares.'+qa+'.headers.customRequestHeaders]',
  ...Object.entries(plan.requestHeaderRemovals).map(([key,value])=>'  '+q(key)+' = '+q(value)),
  '[http.middlewares.'+qa+'.headers.customResponseHeaders]',
  ...Object.entries(plan.responseHeaderRemovals).map(([key,value])=>'  '+q(key)+' = '+q(value)),
  '',
 ].join('\n');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [switchName,host,port,...rest]=process.argv.slice(2);
  if(switchName!=='--isolated-qa'||!/^[0-9]{5}$/.test(port??'')||rest.length)
   throw Error('INSTITUTIONAL_QA_ARGUMENTS_INVALID');
  process.stdout.write(renderInstitutionalQaTraefik({enabled:true,host,upstreamPort:Number(port)}));
 }catch{
  process.stderr.write('Usage: native-institutional-traefik-qa.mjs --isolated-qa CANONICAL_HOST LOOPBACK_HIGH_PORT\n');
  process.exitCode=2;
 }
}

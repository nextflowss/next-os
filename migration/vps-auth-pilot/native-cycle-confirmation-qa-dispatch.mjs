// Only wired when a reviewed nominal capability is supplied. The normal
// runtime and the sales sandbox do not admit either operation by default.
import {createNativeManualCycleReconciliation} from './native-cycle-reconciliation.mjs';

const reviewOperation='review_cycle_reconciliation';
const saveOperation='save_cycle_reconciliation';
const reply=(status,code)=>Response.json({error:code,code},{status});

export function createCycleConfirmationQaDispatch({executeOperational,withTransaction,key,clock,releaseScope}){
 const reconcile=createNativeManualCycleReconciliation({withTransaction,key,clock,releaseScope});
 if(typeof executeOperational!=='function')throw TypeError('Existing operational service required');
 return async request=>{
  const body=request?.body;
  if(![reviewOperation,saveOperation].includes(body?.operation))return executeOperational(request);
  const {operation,...command}=body;
  const review=operation===reviewOperation;
  if(!review&&!Object.hasOwn(command,'confirmedPlan'))return reply(400,'INVALID_CYCLE_RECONCILIATION');
  try{
   return Response.json(await reconcile({token:request.token,body:command,review}));
  }catch(e){
   if([400,401,403,404,409].includes(e?.status)&&typeof e.code==='string')return reply(e.status,e.code);
   return reply(503,'NATIVE_SERVICE_UNAVAILABLE');
  }
 };
}

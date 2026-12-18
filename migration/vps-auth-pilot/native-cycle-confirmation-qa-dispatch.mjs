// Injected only by a QA harness. The typed lock capability can only be installed
// in a disposable database; neither main launcher configures it by default.
import {createNativeManualCycleReconciliation} from './native-cycle-reconciliation.mjs';

const reviewOperation='review_cycle_reconciliation';
const saveOperation='save_cycle_reconciliation';
const reply=(status,code)=>Response.json({error:code,code},{status});

export function createCycleConfirmationQaDispatch({executeOperational,withTransaction,key,clock}){
 const reconcile=createNativeManualCycleReconciliation({withTransaction,key,clock});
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

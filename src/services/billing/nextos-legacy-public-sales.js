import {base44} from '@/api/base44Client';
import {normalizeBase44FunctionError, unwrapBase44FunctionResponse} from '@/services/ai/aiResponse';

// Keep the classic site's integration intact. The isolated sales build never imports this module.
export const legacyPublicSales={
 async start(payload){
  try{ return unwrapBase44FunctionResponse(await base44.functions.invoke('createNextOSCheckout',payload)); }
  catch(error){throw normalizeBase44FunctionError(error);}
 },
 async status(payload){
  return unwrapBase44FunctionResponse(await base44.functions.invoke('getNextOSCheckoutStatus',payload));
 },
 goToLogin(){return base44.auth.redirectToLogin('/os');},
};

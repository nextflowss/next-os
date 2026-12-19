// This projection does not reserve seats or authorize enrollment. Existing
// workspace limits are only reported if present on the canonical company.
const commercialLimits=Object.freeze({start:3,business:10,pro:20,pro_max:40});

export function nativeCommercialStaffLimit(plan){
 return typeof plan==='string'&&Object.hasOwn(commercialLimits,plan)?commercialLimits[plan]:null;
}

export function nativeStaffCapacity(company){
 const configured=company?.limite_usuarios;
 return {commercialLimit:nativeCommercialStaffLimit(company?.plano),
  configuredLimit:Number.isSafeInteger(configured)&&configured>0?configured:null};
}

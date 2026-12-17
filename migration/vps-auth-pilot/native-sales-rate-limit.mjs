const kinds=new Set(['start','status']);
export function createNativeSalesRateLimit(pool){
 if(typeof pool?.query!=='function')throw TypeError('Dedicated sales database required');
 return async ({kind,key})=>{
  if(!kinds.has(kind)||typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))return false;
  const result=await pool.query('SELECT nextos_sales.take_checkout_bucket($1,$2) AS allowed',[kind,key]);
  return result.rows.length===1&&result.rows[0].allowed===true;
 };
}

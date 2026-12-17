import {createHash} from 'node:crypto';

const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const companyPattern=/^[A-Za-z0-9_-]{1,120}$/;

// Read-only internal boundary, not wired to the server or any route.
// Supply a future dedicated pool with EXECUTE on this one boolean function.
// Do not use this as independent approval for writes or HTTP side effects.
export function createPrincipalContextReader({pool}={}){
 if(typeof pool?.query!=='function')throw TypeError('Dedicated principal read pool required');
 return async function canReadPrincipalContext({sessionToken,companyId}={}){
  if(typeof sessionToken!=='string'||!tokenPattern.test(sessionToken)||
   typeof companyId!=='string'||!companyPattern.test(companyId))return false;
  try{
   const hash=createHash('sha256').update(sessionToken).digest('hex');
   const {rows}=await pool.query(
    'SELECT nextos_platform.can_read_principal_context($1,$2) AS allowed',[hash,companyId]);
   return Array.isArray(rows)&&rows.length===1&&rows[0]?.allowed===true;
  }catch{return false;}
 };
}

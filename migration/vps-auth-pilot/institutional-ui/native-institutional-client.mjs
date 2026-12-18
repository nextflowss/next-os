// Narrow build alias for the original public catalogue/portfolio readers.
// Never performs SDK authentication or sends browser cookies.
export function createInstitutionalClient(fetcher=globalThis.fetch?.bind(globalThis)){
 return Object.freeze({functions:Object.freeze({async invoke(name,body={}){
  const fields=Object.keys(body??{});
  const catalog=fields.length===1&&fields[0]==='operation'&&body.operation==='catalog';
  if(name!=='publicPortfolio'||body===null||Object.getPrototypeOf(body)!==Object.prototype||
   fields.length!==0&&!catalog||typeof fetcher!=='function')throw Error('Leitura institucional indisponível.');
  const path='/api/v1/public/site/'+(catalog?'catalog':'portfolio');
  const response=await fetcher(path,{method:'GET',mode:'same-origin',credentials:'omit',cache:'no-store',
   redirect:'error',referrerPolicy:'no-referrer'});
  const value=await response.json();
  if(!response.ok||!(catalog?Array.isArray(value?.products):Array.isArray(value?.works)&&Array.isArray(value?.media)))
   throw Error('Leitura institucional não confirmada.');
  return {data:value};
 }})});
}
export const base44=createInstitutionalClient();

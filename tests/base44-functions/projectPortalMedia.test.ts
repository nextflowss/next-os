import { resolveProjectPortalFolders } from "../../base44/shared/project-portal-media.ts";
function eq(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}));}
const folder=(id:string,name:string,parent:string)=>({id,name,mimeType:"application/vnd.google-apps.folder",parents:[parent]});
function fixture(){
  const scope={portal_kind:"project",portal_project_id:"p",cliente_id:"c",driveFolderId:"root",clientDriveFolderId:"client",driveMateriaisFolderId:"materials",driveEntregaveisFolderId:"final"};
  const root=folder("root","PROJETO - teste","client");
  const materials=folder("materials","01_MATERIAIS","root");
  const final=folder("final","02_ENTREGAVEIS","root");
  const raw=folder("raw","BRUTOS","materials");
  const h=folder("h","Videos 16x9","raw"),v=folder("v","Videos 9x16","raw");
  const rows:any[]=[root,materials,final,raw,h,v,folder("photos","Imagens","raw"),folder("selected","SELECIONADOS","materials"),{id:"audio",name:"interno.ogg",mimeType:"audio/ogg",parents:["materials"]},{id:"take1",name:"horizontal.mp4",mimeType:"video/mp4",parents:["h"]},{id:"take2",name:"vertical.mov",mimeType:"video/quicktime",parents:["v"]}];
  const writes:string[]=[];
  return {scope,rows,writes,deps:{getFolder:async(id:string)=>rows.find(f=>f.id===id)||null,listChildren:async(id:string)=>rows.filter(f=>f.parents.includes(id)),ensureReader:async(id:string)=>{writes.push(id);return true;}}};
}
Deno.test("projeto libera só a entrega e pastas de takes verificadas, nunca materiais, fotos brutas ou raiz",async()=>{
  const {scope,deps,writes}=fixture();
  const result=await resolveProjectPortalFolders(scope,deps);
  eq(result,{deliverablesId:"final",rawFolders:[{id:"h",label:"Takes brutos · 16:9"},{id:"v",label:"Takes brutos · 9:16"}]});
  eq(writes,["final","h","v"]);
});
Deno.test("não compartilha pasta ambígua, arquivo interno, atalhos ou vínculo de outro projeto",async()=>{
  const {scope,deps,writes,rows}=fixture();
  rows.push(folder("duplicate","Videos 16x9","raw"));
  rows.push({id:"pdf",name:"interno.pdf",mimeType:"application/pdf",parents:["v"]});
  rows.find(f=>f.id==="final").appProperties={nextos_project_id:"other"};
  eq(await resolveProjectPortalFolders(scope,deps),{deliverablesId:"",rawFolders:[]});
  eq(writes,[]);
});
Deno.test("publica o destino moderno somente após confirmação de permissão, sem reaproveitar destino estrangeiro",async()=>{
  const {scope,deps,rows,writes}=fixture();
  rows.splice(rows.findIndex(x=>x.id==="raw"),1);
  rows.push(folder("modern","BRUTOS_VIDEOS","materials"),{id:"movie",name:"take.mp4",mimeType:"video/mp4",parents:["modern"]});
  const r=await resolveProjectPortalFolders({...scope,driveBrutosVideosFolderId:"modern"},deps);
  eq(r.rawFolders,[{id:"modern",label:"Takes brutos"}]);eq(writes,["final","modern"]);
  const denied=await resolveProjectPortalFolders({...scope,driveBrutosVideosFolderId:"modern"},{...deps,ensureReader:async()=>false});
  eq(denied,{deliverablesId:"",rawFolders:[]});
});

Deno.test("raiz de outro cliente não é compartilhada mesmo quando a referência é conhecida",async()=>{
  const {scope,deps,rows,writes}=fixture();
  rows.find(f=>f.id==="root").parents=["other-client"];
  eq(await resolveProjectPortalFolders(scope,deps),{deliverablesId:"",rawFolders:[]});
  eq(writes,[]);
});
Deno.test("listagem dos finais não percorre ou libera os brutos novamente",async()=>{
  const {scope,deps,writes}=fixture();
  eq(await resolveProjectPortalFolders(scope,deps,false),{deliverablesId:"final",rawFolders:[]});
  eq(writes,["final"]);
});

Deno.test("preserva a chave do Drive somente no destino verificado e acessível",async()=>{
  const {scope,deps,rows}=fixture();
  rows.find(f=>f.id==="final").resourceKey="0-finalKey";
  rows.find(f=>f.id==="h").webViewLink="https://drive.google.com/drive/folders/h?resourcekey=0-takeKey";
  rows.find(f=>f.id==="v").webViewLink="https://drive.google.com/drive/folders/unrelated?resourcekey=0-other";
  const result=await resolveProjectPortalFolders(scope,deps);
  eq(result.deliverablesResourceKey,"0-finalKey");
  eq(result.rawFolders,[
    {id:"h",label:"Takes brutos · 16:9",resourceKey:"0-takeKey"},
    {id:"v",label:"Takes brutos · 9:16"},
  ]);
  const denied=await resolveProjectPortalFolders(scope,{...deps,ensureReader:async()=>false});
  eq(denied,{deliverablesId:"",rawFolders:[]});
});

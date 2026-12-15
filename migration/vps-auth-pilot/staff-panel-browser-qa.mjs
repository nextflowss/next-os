import assert from 'node:assert/strict';
import {createHash,X509Certificate} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Invoked only by the HTTPS/PostgreSQL QA runner with a generated cert and account.
export async function checkStaffPanelInChromium({origin,cert,email,password,playwrightPath,executablePath}){
 const target=new URL(origin);
 assert.equal(target.hostname,'localhost');
 assert.ok(target.port);
 assert.match(email,/@example\.invalid$/);
 const spki=new X509Certificate(cert).publicKey.export({type:'spki',format:'der'});
 const fingerprint=createHash('sha256').update(spki).digest('base64');
 const {chromium}=await import(pathToFileURL(playwrightPath));
 const browser=await chromium.launch({executablePath,headless:true,args:[
  '--host-resolver-rules=MAP localhost 127.0.0.1','--no-proxy-server',
  '--ignore-certificate-errors-spki-list='+fingerprint,
 ]});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const unexpected=[];
  await page.route('**/*',route=>{
   if(new URL(route.request().url()).origin!==origin){unexpected.push(route.request().url());return route.abort();}
   return route.continue();
  });
  const contains=async text=>page.getByText(text,{exact:true}).waitFor();
  await page.goto(origin+'/os/projetos');
  await page.waitForURL(origin+'/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByRole('link',{name:'Abrir painel de Projetos'}).click();
  await page.waitForURL(origin+'/os/projetos');
  await contains('30 projeto(s) carregado(s).');
  assert.equal(await page.getByRole('listitem').count(),30);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole('button',{name:'Carregar mais'}).click();
  await contains('32 projeto(s) carregado(s).');
  assert.equal(await page.getByRole('listitem').count(),32);
  await page.getByRole('button',{name:'Entregáveis: Projeto 1',exact:true}).click();
  const deliveries=page.getByRole('list',{name:'Entregáveis do projeto'});
  await contains('2 entregável(is) carregado(s).');
  assert.equal(await deliveries.getByRole('listitem').count(),2);
  await deliveries.getByText(/^Produção · [0-9]{2}\/[0-9]{2}\/[0-9]{4}$/).waitFor();
  await page.getByLabel('Filtrar entregáveis',{exact:true}).selectOption('hoje');
  await deliveries.getByText('Hoje',{exact:true}).waitFor();
  assert.equal(await deliveries.getByText('Atrasado',{exact:true}).count(),0);
  await page.getByLabel('Filtrar entregáveis',{exact:true}).selectOption('atrasados');
  await deliveries.getByText('Atrasado',{exact:true}).waitFor();
  assert.equal(await deliveries.getByText('Hoje',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Entregáveis: Projeto 2',exact:true}).click();
  await contains('Sem acesso aos entregáveis deste projeto ou sessão expirada.');
  assert.equal(await deliveries.getByRole('listitem').count(),0);

  await page.getByLabel('Empresa',{exact:true}).selectOption('QA-C');
  await contains('Nenhum projeto ativo nesta empresa.');
  assert.equal(await deliveries.count(),0);
  assert.equal(await page.getByRole('listitem').count(),0);
  await page.getByLabel('Empresa',{exact:true}).selectOption('QA-D');
  await contains('Teu perfil não tem acesso a Projetos nesta empresa.');
  assert.equal(await page.getByRole('listitem').count(),0);
  await page.route('**/api/v1/staff/projects?company=QA-A',route=>route.fulfill({status:503,contentType:'application/json',body:'{}'}),{times:1});
  await page.getByLabel('Empresa',{exact:true}).selectOption('QA-A');
  await contains('Não foi possível carregar os projetos.');
  await page.getByRole('button',{name:'Tentar novamente'}).click();
  await contains('30 projeto(s) carregado(s).');
  await page.reload();
  await contains('30 projeto(s) carregado(s).');
  await page.setViewportSize({width:1366,height:768});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.getByRole('button',{name:'Sair'}).click();
  await page.waitForURL(origin+'/entrar');
  await page.goto(origin+'/os');
  await page.waitForURL(origin+'/entrar');
  assert.deepEqual(unexpected,[]);
  console.log('NEXTOS_STAFF_PANEL_CHROMIUM_OK');
 }finally{await browser.close();}
}

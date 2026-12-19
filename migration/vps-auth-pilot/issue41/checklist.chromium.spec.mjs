// Playwright E2E contract for a disposable native candidate. Never points to production.
import {test,expect} from '@playwright/test';
const base=process.env.NEXTOS_ISSUE41_QA_ORIGIN;
if(base!=='https://127.0.0.1:18441')throw Error('QA origin must be https://127.0.0.1:18441');
test('start cycle, edit one checklist item, reload and verify',async({page})=>{
 await page.goto(base+'/os/ciclos');
 // Requires a synthetic company, signed-in QA Admin and opted-in new audiovisual cycle.
 await page.getByRole('button',{name:/iniciar ciclo/i}).click();
 await expect(page.getByText('Planejamento')).toBeVisible();
 await page.getByRole('button',{name:/iniciar ciclo/i}).last().click();
 await expect(page.getByText(/3 tarefas operacionais confirmadas/i)).toBeVisible();
 await page.reload();
 await page.getByRole('link',{name:/tarefas/i}).click();
 await page.getByText('Planejamento',{exact:true}).click();
 await page.getByRole('checkbox',{name:'Briefing validado'}).check();
 await page.reload();
 await expect(page.getByRole('checkbox',{name:'Briefing validado'})).toBeChecked();
});

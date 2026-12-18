import {createHash} from 'node:crypto';

// All values here are synthetic browser and HTTP fixtures.
export function institutionalFixture(overrides={}){
 const entry={
  works:[{id:'work-fixture',nome_do_trabalho:'Case sintético de teste',slug:'fixture',categoria:'Teste',resumo:'Resumo fictício',
   desafio:'',solucao:'',servicos_prestados:'',materiais_produzidos:'',resultados:'',capa:'',galeria:'campo-antigo-não-publicado',
   destaque_home:true,visivel_no_site:true,ordem_exibicao:0}],
  media:[],
  products:[{id:'product-fixture',nome_produto:'Produto sintético de teste',slug:'fixture',linha:'Teste',categoria_produto:'assinatura',
   tipo_contrato:'recorrencia',preco:12,preco_tipo:'fixo',ideal_para:'Teste',servicos_incluidos:[],entregaveis:[],
   preco_publico_resumo:'',faixa_preco_publica:'',entrega_padrao:'',inclui:'',nao_inclui:'',minimo_meses:0,
   resumo_comercial:'Resumo fictício',beneficios_comerciais:'',destaque_site:false,ordem_exibicao_site:0,
   imagem_capa_site:'',status:'ativo',visivel_no_site:true}],
  ...overrides,
 };
 return entry;
}
export function approvedInstitutionalFixture(source=institutionalFixture(),origins=[]){
 const bytes=Buffer.from(JSON.stringify(source));
 return {bytes,reviewedSha256:createHash('sha256').update(bytes).digest('hex'),approvedMediaOrigins:origins};
}

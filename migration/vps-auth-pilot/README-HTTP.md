# Next OS — piloto HTTP independente

Base: dc9060bb60def2471727b01f149d33b49226257d.

Rotas isoladas: POST /auth/login, GET /auth/session?companyId=..., POST /auth/logout. Não inicia listener automaticamente; somente Node 22 e a interface de sessões existente. Cookie __Host-nextos_session, Secure, HttpOnly, SameSite=Strict; token ausente no JSON; origem HTTPS exata exigida para mutações.

Teste: `node --test migration/vps-auth-pilot/http.test.mjs`. Resultado local: 6/6, HTTP loopback, persistência sintética. Blob SHA Git dos arquivos testados: http.mjs 22a5f8422aea98553785b05652df9b364d8522b6; http.test.mjs b6c74e19ab348aab361eac5d2a1fb476e848592c.

NO-GO produção: falta PostgreSQL real, privilégio mínimo, limitação distribuída por identidade/IP, provisionamento e recuperação, TLS e navegador, permissões por módulo, portal, integração frontend e QA independente. Limitador global do piloto é inadequado para uso público. Sem alteração de main, DNS, Base44 ou VPS de produção.

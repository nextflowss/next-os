import { QueryClient } from '@tanstack/react-query';


export const queryClientInstance = new QueryClient({
	defaultOptions: {
		queries: {
			// Evita que cada navegação entre telas dispare novamente as mesmas leituras.
			// As mutações continuam invalidando os dados que realmente mudaram.
			// Leituras confirmadas ficam quentes entre telas; writes invalidam os campos afetados.
			staleTime: 10 * 60_000,
			gcTime: 30 * 60_000,
			refetchOnWindowFocus: false,
			// A reconexao nao gera rajadas; ao ficar obsoleto, a proxima consulta revalida.
			refetchOnReconnect: false,
			retry: (failureCount, error) => {
				const operationalError = /** @type {Error & {retryHandled?:boolean, status?:number, response?:{status?:number}}} */ (error);
				if (operationalError?.retryHandled) return false;
				const status = Number(operationalError?.status ?? operationalError?.response?.status ?? 0);
				return failureCount < 2 && (status === 0 || status >= 500);
			},
			retryDelay: (attempt) => Math.min(500 * (2 ** attempt) + Math.random() * 750, 4_000),
		},
	},
});
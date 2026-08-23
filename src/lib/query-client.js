import { QueryClient } from '@tanstack/react-query';


export const queryClientInstance = new QueryClient({
	defaultOptions: {
		queries: {
			// Evita que cada navegação entre telas dispare novamente as mesmas leituras.
			// As mutações continuam invalidando os dados que realmente mudaram.
			staleTime: 30_000,
			gcTime: 10 * 60_000,
			refetchOnWindowFocus: false,
			refetchOnReconnect: true,
			retry: 1,
			retryDelay: (attempt) => Math.min(750 * (attempt + 1), 2_000),
		},
	},
});
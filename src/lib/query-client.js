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
			retry: (failureCount, error) => {
				if (error?.retryHandled) return false;
				const status = Number(error?.status ?? error?.response?.status ?? 0);
				return failureCount < 2 && (status === 0 || status >= 500);
			},
			retryDelay: (attempt) => Math.min(500 * (2 ** attempt) + Math.random() * 750, 4_000),
		},
	},
});
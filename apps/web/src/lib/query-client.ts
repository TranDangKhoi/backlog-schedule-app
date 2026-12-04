import { QueryClient } from '@tanstack/react-query'

/** One shared client: used by React (QueryClientProvider) and by route loaders for prefetching. */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
})

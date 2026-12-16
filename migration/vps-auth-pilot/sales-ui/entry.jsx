import React from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter, Route, Routes} from 'react-router-dom';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import NextOSLanding from '@/pages/NextOSLanding';
import NextOSActivate from '@/pages/NextOSActivate';
import '@/index.css';
import {createNativeSalesClient} from './native-sales-client.mjs';

const sales=createNativeSalesClient({fetcher:globalThis.fetch.bind(globalThis)});
const query=new QueryClient();
createRoot(document.getElementById('root')).render(
 <QueryClientProvider client={query}>
  <BrowserRouter>
   <Routes>
    <Route path="/next-os" element={<NextOSLanding sales={sales}/>}/>
    <Route path="/next-os/ativar" element={<NextOSActivate sales={sales}/>}/>
   </Routes>
  </BrowserRouter>
 </QueryClientProvider>
);
